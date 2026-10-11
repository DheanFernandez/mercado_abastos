import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { ipDelCliente } from './client-ip.js';

/** Datos de la petición que necesitan los casos de uso para auditar (FR-035). */
export interface ContextoPeticion {
  ip: string | null;
  requestId: string | null;
  userAgent: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
      contexto?: ContextoPeticion;
    }
  }
}

const MAX_USER_AGENT = 300;

/** Calcula el contexto una vez por petición. Va después de `requestIdMiddleware`. */
export function contextoPeticionMiddleware(originSecret: string | undefined) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const userAgent = req.headers['user-agent'];
    req.contexto = {
      ip: ipDelCliente(req, originSecret),
      requestId: req.requestId ?? null,
      userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT) : null,
    };
    next();
  };
}

/** Entrega `{ ip, requestId, userAgent }` a un controlador: `@Contexto() ctx: ContextoPeticion`. */
export const Contexto = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ContextoPeticion =>
    ctx.switchToHttp().getRequest<Request>().contexto ?? {
      ip: null,
      requestId: null,
      userAgent: null,
    },
);
