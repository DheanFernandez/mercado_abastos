import {
  applyDecorators,
  Injectable,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { tap, type Observable } from 'rxjs';

/** Valor de `Cache-Control` de los listados públicos del marketplace (research R10, 60 s). */
export const CACHE_CONTROL_PUBLICO = 'public, max-age=60';

/**
 * Sustituye el `no-store` global de `/api/v1` por una caché pública de 60 s, solo en las respuestas
 * CORRECTAS de la ruta: un error (400, 404, 429) nunca se cachea. Los detalles y las rutas con sesión no
 * usan este decorador y conservan `no-store`.
 */
@Injectable()
export class CachePublicaInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();
    return next.handle().pipe(tap(() => res.setHeader('Cache-Control', CACHE_CONTROL_PUBLICO)));
  }
}

/** `@CachePublica()`: caché pública de 60 s para un listado sin datos de usuario. */
export const CachePublica = () => applyDecorators(UseInterceptors(CachePublicaInterceptor));
