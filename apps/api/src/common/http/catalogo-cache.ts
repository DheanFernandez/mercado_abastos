import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { redactSecrets } from '../redact.js';
import { REDIS_ACELERACION } from '../../redis/redis.module.js';

/** TTL de la caché del catálogo público (segundos). */
export const TTL_CATALOGO_SEGUNDOS = 60;

const PREFIJO = 'cat:';
const CLAVE_INDICE = 'cat:keys';
/** Peticiones con URL enorme no se cachean: evita llenar Redis con búsquedas arbitrarias. */
const LARGO_MAXIMO_CLAVE = 300;

/**
 * Cache-aside del catálogo público (listados de productos, categorías y tiendas) sobre Redis.
 * PostgreSQL es la fuente de verdad: cualquier fallo de Redis se traduce en "no hay caché" y la
 * petición se atiende desde la base (principio V). Las claves se indexan en `cat:keys` para poder
 * invalidarlas todas de golpe al crear, editar o borrar productos o categorías.
 */
@Injectable()
export class CatalogoCache {
  private readonly logger = new Logger(CatalogoCache.name);

  /**
   * @param activa `false` (CATALOGO_CACHE=off) desactiva la caché: nunca lee ni escribe en Redis y las
   *   respuestas llevan `X-Cache: BYPASS`. Solo para comparar con y sin caché en las pruebas de carga.
   */
  constructor(
    @Inject(REDIS_ACELERACION) private readonly redis: Redis,
    readonly activa: boolean = true,
    /** LOG_REQUESTS: `false` no escribe una línea HIT/MISS por petición (solo pruebas de carga locales). */
    readonly registrarAciertos: boolean = true,
    /** CATALOGO_HIT_CRUDO: `true` envía el JSON guardado tal cual, sin parse + stringify (solo carga local). */
    readonly hitCrudo: boolean = false,
  ) {}

  /** `null` = no hay valor (o Redis no responde). */
  async leer(clave: string): Promise<string | null> {
    if (clave.length > LARGO_MAXIMO_CLAVE) return null;
    try {
      return await this.redis.get(PREFIJO + clave);
    } catch (error) {
      this.avisar('leer', error);
      return null;
    }
  }

  async guardar(clave: string, valor: string): Promise<void> {
    if (clave.length > LARGO_MAXIMO_CLAVE) return;
    try {
      await this.redis
        .multi()
        .set(PREFIJO + clave, valor, 'EX', TTL_CATALOGO_SEGUNDOS)
        .sadd(CLAVE_INDICE, PREFIJO + clave)
        .expire(CLAVE_INDICE, TTL_CATALOGO_SEGUNDOS * 2)
        .exec();
    } catch (error) {
      this.avisar('guardar', error);
    }
  }

  /** Borra todo el catálogo cacheado. Devuelve cuántas claves había (0 si no hay o falla Redis). */
  async invalidar(): Promise<number> {
    try {
      const claves = await this.redis.smembers(CLAVE_INDICE);
      if (claves.length > 0) await this.redis.del(...claves);
      await this.redis.del(CLAVE_INDICE);
      this.logger.log(`Caché del catálogo invalidada (${claves.length} claves)`);
      return claves.length;
    } catch (error) {
      // Peor caso: los datos viejos caducan solos en 60 s.
      this.avisar('invalidar', error);
      return 0;
    }
  }

  private avisar(operacion: string, error: unknown): void {
    const mensaje = error instanceof Error ? error.message || error.name : String(error);
    this.logger.warn(`Caché del catálogo: no se pudo ${operacion}: ${redactSecrets(mensaje)}`);
  }
}
