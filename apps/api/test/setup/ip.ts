import { randomInt } from 'node:crypto';
import { testEnv } from './test-env.js';

/** Cabeceras para que la API vea la petición como venida de `ip` (research R3). */
export function desdeIp(ip: string): Record<string, string> {
  return { 'x-origin-secret': testEnv.ORIGIN_SECRET, 'x-real-ip': ip };
}

/** IP pública aleatoria (rango de documentación 198.18.0.0/15) para no tocar los límites por IP. */
export function ipAleatoria(): string {
  return `198.${randomInt(18, 20)}.${randomInt(0, 256)}.${randomInt(1, 255)}`;
}
