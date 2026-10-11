import type { NextFunction, Request, Response } from 'express';

/**
 * `Cache-Control: no-store` en todo `/api/v1`: ninguna respuesta con datos de usuario o tokens debe
 * quedar en la caché de Vercel ni del navegador (research R3).
 */
export function noStoreMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  next();
}
