import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('HTTP');

/**
 * Una línea de log por petición con método, ruta, estado, duración, IP y `request_id` (research
 * R12), para cruzarla con `audit_log`. Nunca registra la query, las cabeceras ni el cuerpo, que
 * pueden llevar secretos (FR-037). Omite /health, que Render consulta cada pocos segundos.
 */
export function registroPeticionesMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const ruta = (req.originalUrl ?? req.url ?? '').split('?')[0] ?? '';
  if (ruta.startsWith('/health')) {
    next();
    return;
  }
  const inicio = performance.now();
  res.on('finish', () => {
    const ms = Math.round(performance.now() - inicio);
    logger.log(
      `${req.method} ${ruta} ${res.statusCode} ${ms}ms ip=${req.contexto?.ip ?? '-'} req=${req.requestId ?? '-'}`,
    );
  });
  next();
}
