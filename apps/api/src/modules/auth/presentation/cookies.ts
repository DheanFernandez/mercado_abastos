import type { CookieOptions, Response } from 'express';
import type { AppConfig } from '../../../config/env.schema.js';

/** Ruta de la cookie: solo viaja a refresh y logout (research R3). */
export const RUTA_COOKIE = '/api/v1/auth';

/**
 * Nombre de la cookie de refresh. El prefijo `__Secure-` obliga al navegador a exigir `Secure`;
 * con COOKIE_SECURE=false (solo desarrollo) se usa el nombre sin prefijo.
 */
export function nombreCookieRefresh(config: Pick<AppConfig, 'COOKIE_SECURE'>): string {
  return config.COOKIE_SECURE ? '__Secure-mr_rt' : 'mr_rt';
}

function opciones(config: Pick<AppConfig, 'COOKIE_SECURE'>): CookieOptions {
  // Sin Domain: cookie del dominio de la web, que la recibe a través del rewrite /api/*.
  return { httpOnly: true, secure: config.COOKIE_SECURE, sameSite: 'lax', path: RUTA_COOKIE };
}

/** `Max-Age` = lo que queda hasta el vencimiento absoluto de la sesión (FR-015). */
export function ponerCookieRefresh(
  res: Response,
  config: Pick<AppConfig, 'COOKIE_SECURE'>,
  refreshToken: string,
  venceEn: Date,
  ahora: Date,
): void {
  res.cookie(nombreCookieRefresh(config), refreshToken, {
    ...opciones(config),
    maxAge: Math.max(0, venceEn.getTime() - ahora.getTime()),
  });
}

export function borrarCookieRefresh(res: Response, config: Pick<AppConfig, 'COOKIE_SECURE'>): void {
  res.clearCookie(nombreCookieRefresh(config), opciones(config));
}
