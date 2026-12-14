import {
  applyDecorators,
  Injectable,
  Logger,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { from, of, switchMap, tap, type Observable } from 'rxjs';
import { CatalogoCache } from './catalogo-cache.js';
import { ponerCabecera } from './respuesta-http.js';

/** `Cache-Control` de los GET públicos del catálogo: CDN 60 s y 120 s más sirviendo copia vieja mientras revalida. */
export const CACHE_CONTROL_PUBLICO = 'public, s-maxage=60, stale-while-revalidate=120';

/** Cabecera de demostración: HIT (vino de Redis), MISS (de PostgreSQL y ahora cacheada) o BYPASS. */
export const CABECERA_CACHE = 'X-Cache';

/**
 * Clave canónica de una URL del catálogo (spec 011): los parámetros se ordenan por nombre y valor, así que
 * `?orden=nombre&q=a` y `?q=a&orden=nombre` comparten entrada de caché. Los parámetros vacíos se conservan.
 */
export function claveCanonica(url: string): string {
  const corte = url.indexOf('?');
  if (corte < 0) return url;
  const ruta = url.slice(0, corte);
  const consulta = url.slice(corte + 1);
  if (consulta === '') return ruta;
  const pares = consulta
    .split('&')
    .filter((p) => p !== '')
    .sort((a, b) => {
      const [na = '', va = ''] = a.split(/=(.*)/s);
      const [nb = '', vb = ''] = b.split(/=(.*)/s);
      return na < nb ? -1 : na > nb ? 1 : va < vb ? -1 : va > vb ? 1 : 0;
    });
  return `${ruta}?${pares.join('&')}`;
}

/**
 * Cache-aside de un GET público del catálogo: responde desde Redis (X-Cache: HIT) o ejecuta el handler,
 * guarda la respuesta 60 s (X-Cache: MISS) y sustituye el `no-store` global por `Cache-Control` público.
 * Solo se cachean respuestas CORRECTAS: un error (400, 404, 429) nunca se guarda ni lleva la cabecera
 * pública. Se aplica únicamente con `@CachePublica()` en rutas sin sesión ni datos de usuario.
 */
@Injectable()
export class CachePublicaInterceptor implements NestInterceptor {
  private readonly logger = new Logger('CatalogoCache');

  constructor(private readonly cache: CatalogoCache) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const clave = claveCanonica(req.originalUrl ?? req.url ?? '');

    // CATALOGO_CACHE=off: ni lee ni escribe en Redis ni cambia el Cache-Control (solo pruebas de carga).
    if (!this.cache.activa) {
      ponerCabecera(res, CABECERA_CACHE, 'BYPASS');
      return next.handle();
    }

    const publicar = (estado: 'HIT' | 'MISS') => {
      ponerCabecera(res, 'Cache-Control', CACHE_CONTROL_PUBLICO);
      ponerCabecera(res, CABECERA_CACHE, estado);
    };

    return from(this.cache.leer(clave)).pipe(
      switchMap((guardado) => {
        if (guardado !== null) {
          publicar('HIT');
          if (this.cache.registrarAciertos) this.logger.log(`HIT ${clave}`);
          if (this.cache.hitCrudo) {
            // El texto guardado ya es JSON (JSON.stringify del cuerpo): se envía tal cual, con el mismo
            // Content-Type que pondría res.json(). Ahorra un JSON.parse y un JSON.stringify por acierto.
            ponerCabecera(res, 'Content-Type', 'application/json; charset=utf-8');
            return of(guardado);
          }
          return of(JSON.parse(guardado) as unknown);
        }
        return next.handle().pipe(
          tap((cuerpo) => {
            publicar('MISS');
            if (this.cache.registrarAciertos) this.logger.log(`MISS ${clave}`);
            void this.cache.guardar(clave, JSON.stringify(cuerpo));
          }),
        );
      }),
    );
  }
}

/** `@CachePublica()`: cache-aside en Redis (60 s) + `Cache-Control` público para un GET sin datos de usuario. */
export const CachePublica = () => applyDecorators(UseInterceptors(CachePublicaInterceptor));
