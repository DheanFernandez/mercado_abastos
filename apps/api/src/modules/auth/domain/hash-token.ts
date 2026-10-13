import { createHash } from 'node:crypto';

/** SHA-256 en hex: lo único que se guarda de un refresh token o de un enlace (FR-020). */
export function sha256Hex(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
