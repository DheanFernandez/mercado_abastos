import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { redactSecrets } from '../../../common/redact.js';
import { REDIS_ACELERACION } from '../../../redis/redis.module.js';
import {
  TTL_MARCA_SESION_SEGUNDOS,
  type SessionCache,
} from '../application/ports/session-cache.js';

const clave = (sesionId: string) => `sess:${sesionId}`;

/** Marca `sess:{sid}` con TTL de 60 s (research R2). Ningún error de Redis se propaga. */
@Injectable()
export class RedisSessionCache implements SessionCache {
  private readonly logger = new Logger(RedisSessionCache.name);

  constructor(@Inject(REDIS_ACELERACION) private readonly redis: Redis) {}

  async marcar(sesionId: string): Promise<void> {
    try {
      await this.redis.set(clave(sesionId), '1', 'EX', TTL_MARCA_SESION_SEGUNDOS);
    } catch (error) {
      this.avisar('marcar', error);
    }
  }

  async consultar(sesionId: string): Promise<'VALIDA' | 'DESCONOCIDA'> {
    try {
      return (await this.redis.exists(clave(sesionId))) === 1 ? 'VALIDA' : 'DESCONOCIDA';
    } catch (error) {
      this.avisar('consultar', error);
      return 'DESCONOCIDA';
    }
  }

  async borrar(sesionIds: string[]): Promise<boolean> {
    if (sesionIds.length === 0) return true;
    try {
      await this.redis.del(...sesionIds.map(clave));
      return true;
    } catch (error) {
      // FR-016: la marca caduca sola en 60 s (riesgo residual aceptado en ADR-008).
      this.avisar('borrar', error);
      return false;
    }
  }

  private avisar(operacion: string, error: unknown): void {
    const mensaje = error instanceof Error ? error.message || error.name : String(error);
    this.logger.warn(`No se pudo ${operacion} la marca de sesión: ${redactSecrets(mensaje)}`);
  }
}
