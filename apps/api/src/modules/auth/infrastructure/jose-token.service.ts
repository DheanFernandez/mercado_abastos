import { Inject, Injectable } from '@nestjs/common';
import { ROLES, type Rol } from '@mercado/shared';
import { jwtVerify, SignJWT } from 'jose';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import type {
  AccessToken,
  ClaimsAcceso,
  TokenService,
} from '../application/ports/token.service.js';
import { RELOJ, type Reloj } from '../application/ports/reloj.js';

export const AUDIENCIA = 'mercado-web';
export const EMISOR = 'mercado-api';

/** Access token JWT HS256 firmado con JWT_SECRET (research R2). */
@Injectable()
export class JoseTokenService implements TokenService {
  private readonly clave: Uint8Array;
  private readonly ttlSegundos: number;

  constructor(
    @Inject(APP_CONFIG) config: Pick<AppConfig, 'JWT_SECRET' | 'AUTH_ACCESS_TTL_SECONDS'>,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {
    this.clave = new TextEncoder().encode(config.JWT_SECRET);
    this.ttlSegundos = config.AUTH_ACCESS_TTL_SECONDS;
  }

  async firmar(claims: ClaimsAcceso): Promise<AccessToken> {
    const emitido = Math.floor(this.reloj.ahora().getTime() / 1000);
    const token = await new SignJWT({ sid: claims.sesionId, role: claims.rol })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.usuarioId)
      .setIssuedAt(emitido)
      .setExpirationTime(emitido + this.ttlSegundos)
      .setAudience(AUDIENCIA)
      .setIssuer(EMISOR)
      .sign(this.clave);
    return { token, expiraEnSegundos: this.ttlSegundos };
  }

  async verificar(token: string): Promise<ClaimsAcceso | null> {
    try {
      const { payload } = await jwtVerify(token, this.clave, {
        algorithms: ['HS256'],
        audience: AUDIENCIA,
        issuer: EMISOR,
        currentDate: this.reloj.ahora(),
        requiredClaims: ['sub', 'sid', 'role', 'iat', 'exp'],
      });
      const { sub, sid, role } = payload;
      if (
        typeof sub !== 'string' ||
        typeof sid !== 'string' ||
        !(ROLES as readonly unknown[]).includes(role)
      ) {
        return null;
      }
      return { usuarioId: sub, sesionId: sid, rol: role as Rol };
    } catch {
      return null;
    }
  }
}
