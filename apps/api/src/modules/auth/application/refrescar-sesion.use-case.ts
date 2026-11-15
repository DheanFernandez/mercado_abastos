import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { AppException } from '../../../common/http/app-exception.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { esSesionValida } from '../domain/sesion.js';
import type { SesionAbierta } from './abrir-sesion.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import { SESSION_CACHE, type SessionCache } from './ports/session-cache.js';
import { SESIONES_REPOSITORY, type SesionesRepository } from './ports/sesiones.repository.js';
import { TOKEN_SERVICE, type TokenService } from './ports/token.service.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';
import { RevocarSesiones } from './revocar-sesiones.service.js';

const sesionInvalida = () =>
  new AppException('SESION_INVALIDA', 'Tu sesión ya no es válida. Inicia sesión de nuevo.');

const refreshRotado = () =>
  new AppException(
    'REFRESH_ROTADO',
    'La sesión se acaba de renovar en otra pestaña. Vuelve a intentarlo.',
  );

/**
 * Renovación de la sesión con refresh token rotativo (FR-015, research R2):
 *
 * - Token vigente y sesión válida: se rota (en la transacción, con UPDATE condicional), se renueva
 *   `last_activity_at` y se firma un access token nuevo. El vencimiento absoluto no cambia.
 * - Token ya rotado hace menos del margen (20 s): REFRESH_ROTADO, sin revocar (dos pestañas).
 * - Token ya rotado hace más: posible robo. Se revoca la sesión (REUSO_REFRESH), se audita
 *   REFRESH_REUSO_DETECTADO y se responde SESION_INVALIDA.
 */
@Injectable()
export class RefrescarSesionUseCase {
  private readonly margenMs: number;

  constructor(
    @Inject(APP_CONFIG) config: Pick<AppConfig, 'AUTH_REFRESH_GRACE_SECONDS'>,
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(SESIONES_REPOSITORY) private readonly sesiones: SesionesRepository,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(TOKEN_SERVICE) private readonly tokens: TokenService,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    private readonly revocar: RevocarSesiones,
    @Inject(SESSION_CACHE) private readonly cache: SessionCache,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {
    this.margenMs = config.AUTH_REFRESH_GRACE_SECONDS * 1000;
  }

  async ejecutar(refreshToken: string | undefined, ctx: ContextoPeticion): Promise<SesionAbierta> {
    if (!refreshToken) throw sesionInvalida();
    const encontrado = await this.sesiones.buscarPorRefresh(refreshToken);
    if (!encontrado) throw sesionInvalida();
    const { sesion, usuario } = encontrado;
    const ahora = this.reloj.ahora();

    if (encontrado.rotadoEn !== null) {
      if (ahora.getTime() - encontrado.rotadoEn.getTime() <= this.margenMs) throw refreshRotado();
      await this.reusoDetectado(sesion.id, usuario, ctx);
      throw sesionInvalida();
    }
    if (!esSesionValida(sesion, usuario.estado, ahora)) throw sesionInvalida();

    const nuevoRefresh = randomBytes(32).toString('base64url');
    await this.transacciones.ejecutar(async (tx) => {
      const rotado = await this.sesiones.rotarRefresh(
        encontrado.tokenId,
        sesion.id,
        nuevoRefresh,
        ahora,
        tx,
      );
      // Otro refresh con el mismo token ganó la carrera: no es un robo, es otra pestaña.
      if (!rotado) throw refreshRotado();
      await this.sesiones.registrarActividad(sesion.id, ahora, tx);
    });

    const cuenta = await this.usuarios.buscarPorId(usuario.id);
    if (!cuenta) throw sesionInvalida();
    const { token, expiraEnSegundos } = await this.tokens.firmar({
      usuarioId: cuenta.id,
      sesionId: sesion.id,
      rol: cuenta.rol,
    });
    await this.cache.marcar(sesion.id);
    return {
      accessToken: token,
      expiraEnSegundos,
      refreshToken: nuevoRefresh,
      sesionId: sesion.id,
      venceEn: sesion.venceEn,
      usuario: cuenta,
    };
  }

  private async reusoDetectado(
    sesionId: string,
    usuario: { id: string; rol: string },
    ctx: ContextoPeticion,
  ): Promise<void> {
    const revocadas = await this.transacciones.ejecutar(async (tx) => {
      const ids = await this.revocar.revocarUna(sesionId, 'REUSO_REFRESH', tx);
      await this.auditoria.registrar(
        {
          accion: 'REFRESH_REUSO_DETECTADO',
          actorId: usuario.id,
          actorRol: usuario.rol,
          entidadTipo: 'SESION',
          entidadId: sesionId,
          resultado: 'RECHAZADO',
          detalles: { sesionId },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return ids;
    });
    // Aunque ya estuviera revocada, se intenta borrar la marca por si quedó alguna.
    await this.revocar.limpiarMarcas(revocadas.length > 0 ? revocadas : [sesionId]);
  }
}
