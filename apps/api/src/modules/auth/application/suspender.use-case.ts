import { Inject, Injectable } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { AccionEstado } from '../domain/catalogos.js';
import { transicionar } from '../domain/estado-cuenta.js';
import {
  exigeOtroAdminActivo,
  validarMotivo,
  validarSuspension,
} from '../domain/politica-suspension.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import type { Actor } from './enlaces-activacion.service.js';
import {
  HISTORIAL_ESTADO_REPOSITORY,
  type HistorialEstadoRepository,
} from './ports/historial-estado.repository.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import {
  TOKENS_UN_USO_REPOSITORY,
  type TokensUnUsoRepository,
} from './ports/tokens-un-uso.repository.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';
import { RevocarSesiones } from './revocar-sesiones.service.js';

/**
 * Suspensión de una cuenta por el admin (H6, FR-026, FR-027). En una sola transacción: la cuenta
 * pasa a SUSPENDIDA, se cierran todas sus sesiones (motivo SUSPENSION), se invalidan sus enlaces de
 * activación y recuperación pendientes, y se registran el historial y CUENTA_SUSPENDIDA. Después del
 * commit se borran las marcas de Redis para que su siguiente petición reciba 401.
 */
@Injectable()
export class SuspenderUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(HISTORIAL_ESTADO_REPOSITORY) private readonly historial: HistorialEstadoRepository,
    @Inject(TOKENS_UN_USO_REPOSITORY) private readonly tokens: TokensUnUsoRepository,
    private readonly revocar: RevocarSesiones,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async ejecutar(
    usuarioId: string,
    motivoRecibido: string,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<UsuarioPublico> {
    const motivo = validarMotivo(motivoRecibido);

    const { usuario, revocadas } = await this.transacciones.ejecutar(async (tx) => {
      // Primero el bloqueo común y después el de la fila: siempre en este orden (research R11b).
      await this.usuarios.bloquearGestionDeEstados(tx);
      const actual = await this.usuarios.buscarPorIdParaActualizar(usuarioId, tx);
      if (!actual) throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');

      validarSuspension({ actorId: actor.id, usuarioId, otrosAdminsActivos: null });
      const estadoNuevo = transicionar(actual.estado, 'SUSPENDER', {
        tieneContrasena: actual.passwordHash !== null,
      });
      if (exigeOtroAdminActivo(actual)) {
        validarSuspension({
          actorId: actor.id,
          usuarioId,
          otrosAdminsActivos: await this.usuarios.contarAdminsActivos(usuarioId, tx),
        });
      }

      const suspendido = await this.usuarios.cambiarEstado(usuarioId, estadoNuevo, tx);
      const sesiones = await this.revocar.revocarTodas(usuarioId, 'SUSPENSION', tx);
      await this.tokens.invalidarPendientes(usuarioId, null, this.reloj.ahora(), tx);
      await this.historial.registrar(
        { usuarioId, accion: AccionEstado.SUSPENDER, motivo, adminId: actor.id },
        tx,
      );
      await this.auditoria.registrar(
        {
          accion: 'CUENTA_SUSPENDIDA',
          actorId: actor.id,
          actorRol: actor.rol,
          entidadTipo: 'USUARIO',
          entidadId: usuarioId,
          resultado: 'OK',
          detalles: { motivo, sesionesCerradas: sesiones.length },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return { usuario: suspendido, revocadas: sesiones };
    });

    await this.revocar.limpiarMarcas(revocadas);
    return sinContrasena(usuario);
  }
}
