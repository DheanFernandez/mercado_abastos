import { Inject, Injectable } from '@nestjs/common';
import type { Rol } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { SESIONES_REPOSITORY, type SesionesRepository } from './ports/sesiones.repository.js';
import { TOKEN_SERVICE, type TokenService } from './ports/token.service.js';
import { RevocarSesiones } from './revocar-sesiones.service.js';

export interface CredencialesDeSesion {
  /** Refresh token de la cookie. */
  refreshToken?: string;
  /** Access token del `Authorization: Bearer`, si no hay cookie. */
  accessToken?: string;
}

/**
 * Cierre de la sesión actual (FR-013): revoca solo esa sesión (FR-014) con motivo LOGOUT y lo
 * audita. Es idempotente: sin credenciales, o con una sesión ya cerrada, no hace nada.
 */
@Injectable()
export class CerrarSesionUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(SESIONES_REPOSITORY) private readonly sesiones: SesionesRepository,
    @Inject(TOKEN_SERVICE) private readonly tokens: TokenService,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    private readonly revocar: RevocarSesiones,
  ) {}

  async ejecutar(credenciales: CredencialesDeSesion, ctx: ContextoPeticion): Promise<void> {
    const sesion = await this.identificar(credenciales);
    if (!sesion) return;

    const revocadas = await this.transacciones.ejecutar(async (tx) => {
      const ids = await this.revocar.revocarUna(sesion.sesionId, 'LOGOUT', tx);
      if (ids.length > 0) {
        await this.auditoria.registrar(
          {
            accion: 'LOGOUT',
            actorId: sesion.usuarioId,
            actorRol: sesion.rol,
            entidadTipo: 'SESION',
            entidadId: sesion.sesionId,
            resultado: 'OK',
            detalles: { sesionId: sesion.sesionId },
            ip: ctx.ip,
            requestId: ctx.requestId,
          },
          tx,
        );
      }
      return ids;
    });
    await this.revocar.limpiarMarcas(revocadas);
  }

  private async identificar(
    credenciales: CredencialesDeSesion,
  ): Promise<{ sesionId: string; usuarioId: string; rol: Rol } | null> {
    if (credenciales.refreshToken) {
      const encontrado = await this.sesiones.buscarPorRefresh(credenciales.refreshToken);
      if (encontrado) {
        return {
          sesionId: encontrado.sesion.id,
          usuarioId: encontrado.usuario.id,
          rol: encontrado.usuario.rol,
        };
      }
    }
    if (credenciales.accessToken) {
      const claims = await this.tokens.verificar(credenciales.accessToken);
      if (claims)
        return { sesionId: claims.sesionId, usuarioId: claims.usuarioId, rol: claims.rol };
    }
    return null;
  }
}
