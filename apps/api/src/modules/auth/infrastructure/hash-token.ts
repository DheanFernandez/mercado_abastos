import { createHash, randomBytes } from 'node:crypto';

/** Token opaco de 32 bytes en base64url (43 caracteres): refresh tokens y enlaces (research R4). */
export function generarToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 en hex: lo único que se guarda de un token (FR-020). */
export function sha256Hex(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
