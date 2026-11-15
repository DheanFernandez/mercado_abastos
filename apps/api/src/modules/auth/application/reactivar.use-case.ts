import { Inject, Injectable } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { AccionEstado } from '../domain/catalogos.js';
import { transicionar } from '../domain/estado-cuenta.js';
import { validarMotivo } from '../domain/politica-suspension.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import type { Actor } from './enlaces-activacion.service.js';
import {
  HISTORIAL_ESTADO_REPOSITORY,
  type HistorialEstadoRepository,
} from './ports/historial-estado.repository.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Reactivación de una cuenta suspendida (H6, FR-026). Vuelve a ACTIVA si tiene contraseña, o a
 * PENDIENTE_ACTIVACION si nunca la definió; en ese caso el admin reenvía el enlace (FR-021a), porque
 * los enlaces anteriores quedaron invalidados al suspender. El cambio, el historial y
 * CUENTA_REACTIVADA se confirman juntos.
 */
@Injectable()
export class ReactivarUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(HISTORIAL_ESTADO_REPOSITORY) private readonly historial: HistorialEstadoRepository,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
  ) {}

  async ejecutar(
    usuarioId: string,
    motivoRecibido: string,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<UsuarioPublico> {
    const motivo = validarMotivo(motivoRecibido);

    const usuario = await this.transacciones.ejecutar(async (tx) => {
      const actual = await this.usuarios.buscarPorIdParaActualizar(usuarioId, tx);
      if (!actual) throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');

      const estadoNuevo = transicionar(actual.estado, 'REACTIVAR', {
        tieneContrasena: actual.passwordHash !== null,
      });
      const reactivado = await this.usuarios.cambiarEstado(usuarioId, estadoNuevo, tx);
      await this.historial.registrar(
        { usuarioId, accion: AccionEstado.REACTIVAR, motivo, adminId: actor.id },
        tx,
      );
      await this.auditoria.registrar(
        {
          accion: 'CUENTA_REACTIVADA',
          actorId: actor.id,
          actorRol: actor.rol,
          entidadTipo: 'USUARIO',
          entidadId: usuarioId,
          resultado: 'OK',
          detalles: { motivo, estadoNuevo },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return reactivado;
    });

    return sinContrasena(usuario);
  }
}
