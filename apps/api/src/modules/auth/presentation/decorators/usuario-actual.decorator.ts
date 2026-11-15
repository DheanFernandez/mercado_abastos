import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Rol } from '@mercado/shared';
import type { Request } from 'express';

/** Usuario de la petición, tal como lo deja `JwtSessionGuard`. */
export interface UsuarioAutenticado {
  id: string;
  rol: Rol;
  sesionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      usuario?: UsuarioAutenticado;
    }
  }
}

/** `@UsuarioActual() usuario: UsuarioAutenticado` en una ruta protegida. */
export const UsuarioActual = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): UsuarioAutenticado | undefined =>
    ctx.switchToHttp().getRequest<Request>().usuario,
);
