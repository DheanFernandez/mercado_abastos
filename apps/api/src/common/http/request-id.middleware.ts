import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const ID_VALIDO = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Acepta el `X-Request-Id` recibido si tiene un formato seguro o genera uno nuevo. Lo devuelve en la
 * respuesta y lo deja en `req.requestId` para los logs y `audit_log.request_id` (research R12).
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const recibido = req.headers['x-request-id'];
  const id = typeof recibido === 'string' && ID_VALIDO.test(recibido) ? recibido : randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
