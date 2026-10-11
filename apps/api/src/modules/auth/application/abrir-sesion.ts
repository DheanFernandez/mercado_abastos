import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import type { DbTx } from '../../../database/transaction.js';
import { nuevaSesion, type PoliticaSesion } from '../domain/sesion.js';
import type { Usuario } from '../domain/usuario.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import { SESSION_CACHE, type SessionCache } from './ports/session-cache.js';
import { SESIONES_REPOSITORY, type SesionesRepository } from './ports/sesiones.repository.js';
import { TOKEN_SERVICE, type TokenService } from './ports/token.service.js';

/** Resultado de abrir una sesión: lo que necesita el controlador para responder y poner la cookie. */
export interface SesionAbierta {
  accessToken: string;
  expiraEnSegundos: number;
  /** Refresh token opaco en claro: solo viaja en la cookie; en la BD queda su SHA-256. */
  refreshToken: string;
  sesionId: string;
  /** Vencimiento absoluto de la sesión: fija el Max-Age de la cookie. */
  venceEn: Date;
  usuario: Usuario;
}

/**
 * Abre una sesión dentro de la transacción del caso de uso (registro, login, activación):
 * crea la fila de `auth_sessions` con su refresh token y firma el access token con su `sid`.
 * La marca de Redis se escribe con `marcar` después del commit.
 */
@Injectable()
export class AbrirSesion {
  private readonly politica: PoliticaSesion;

  constructor(
    @Inject(APP_CONFIG)
    config: Pick<
      AppConfig,
      'AUTH_IDLE_ADMIN_SECONDS' | 'AUTH_IDLE_DEFAULT_SECONDS' | 'AUTH_SESSION_MAX_SECONDS'
    >,
    @Inject(SESIONES_REPOSITORY) private readonly sesiones: SesionesRepository,
    @Inject(TOKEN_SERVICE) private readonly tokens: TokenService,
    @Inject(SESSION_CACHE) private readonly cache: SessionCache,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {
    this.politica = {
      inactividadAdminSegundos: config.AUTH_IDLE_ADMIN_SECONDS,
      inactividadRestoSegundos: config.AUTH_IDLE_DEFAULT_SECONDS,
      duracionMaximaSegundos: config.AUTH_SESSION_MAX_SECONDS,
    };
  }

  async abrir(usuario: Usuario, ctx: ContextoPeticion, tx: DbTx): Promise<SesionAbierta> {
    const sesion = nuevaSesion({
      id: randomUUID(),
      usuarioId: usuario.id,
      rol: usuario.rol,
      ahora: this.reloj.ahora(),
      politica: this.politica,
    });
    const refreshToken = randomBytes(32).toString('base64url');
    await this.sesiones.crear({ sesion, refreshToken, ip: ctx.ip, userAgent: ctx.userAgent }, tx);
    const { token, expiraEnSegundos } = await this.tokens.firmar({
      usuarioId: usuario.id,
      sesionId: sesion.id,
      rol: usuario.rol,
    });
    return {
      accessToken: token,
      expiraEnSegundos,
      refreshToken,
      sesionId: sesion.id,
      venceEn: sesion.venceEn,
      usuario,
    };
  }

  /** Marca `sess:{sid}` tras el commit; nunca lanza (si Redis falla, el guard irá a PostgreSQL). */
  marcar(sesionId: string): Promise<void> {
    return this.cache.marcar(sesionId);
  }
}
