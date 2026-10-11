import type { Rol } from '@mercado/shared';

/** Datos que viajan en el access token (research R2). */
export interface ClaimsAcceso {
  usuarioId: string;
  sesionId: string;
  rol: Rol;
}

export interface AccessToken {
  token: string;
  expiraEnSegundos: number;
}

export interface TokenService {
  firmar(claims: ClaimsAcceso): Promise<AccessToken>;
  /** Devuelve los claims si firma, `aud`, `iss` y `exp` son válidos; si no, `null`. */
  verificar(token: string): Promise<ClaimsAcceso | null>;
}

export const TOKEN_SERVICE = Symbol('TOKEN_SERVICE');
