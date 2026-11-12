import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

export interface PeticionConIp {
  /** IP que calcula Express con `trust proxy` = 1 (la que entrega el proxy de Render). */
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

const digest = (valor: string) => createHash('sha256').update(valor).digest();

/** Compara en tiempo constante, también cuando las longitudes difieren. */
function mismoSecreto(recibido: string, esperado: string): boolean {
  return timingSafeEqual(digest(recibido), digest(esperado));
}

function normalizar(ip: string | undefined): string | null {
  if (!ip) return null;
  const sinPrefijo = ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
  return isIP(sinPrefijo) ? sinPrefijo : null;
}

const cabecera = (valor: string | string[] | undefined) =>
  Array.isArray(valor) ? valor[0] : valor;

/**
 * IP real del cliente (research R3). Solo se confía en `x-real-ip` (la que pone Vercel) si la
 * petición trae `x-origin-secret` igual a ORIGIN_SECRET, es decir, si viene del proxy de la web.
 * En cualquier otro caso se usa la IP que entrega el proxy de Render.
 */
export function ipDelCliente(req: PeticionConIp, originSecret: string | undefined): string | null {
  const secreto = cabecera(req.headers['x-origin-secret']);
  if (originSecret && secreto && mismoSecreto(secreto, originSecret)) {
    const real = normalizar(cabecera(req.headers['x-real-ip'])?.trim());
    if (real) return real;
  }
  return normalizar(req.ip);
}
