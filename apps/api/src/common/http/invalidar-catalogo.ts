import {
  applyDecorators,
  Injectable,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { from, map, mergeMap, type Observable } from 'rxjs';
import { CatalogoCache } from './catalogo-cache.js';

const METODOS_DE_LECTURA = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Invalida la caché del catálogo público después de una escritura CORRECTA (crear, editar, cambiar
 * estado o stock, imágenes, borrar). Las lecturas no invalidan y una escritura fallida tampoco: no
 * cambió nada. Se espera a Redis antes de responder para que el cliente que acaba de editar vea su
 * cambio en la siguiente lectura.
 */
@Injectable()
export class InvalidarCatalogoInterceptor implements NestInterceptor {
  constructor(private readonly cache: CatalogoCache) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    if (METODOS_DE_LECTURA.has(req.method)) return next.handle();
    return next
      .handle()
      .pipe(mergeMap((cuerpo) => from(this.cache.invalidar()).pipe(map(() => cuerpo))));
  }
}

/** `@InvalidaCatalogo()`: en un controlador de escritura, vacía la caché pública tras cada cambio. */
export const InvalidaCatalogo = () =>
  applyDecorators(UseInterceptors(InvalidarCatalogoInterceptor));
