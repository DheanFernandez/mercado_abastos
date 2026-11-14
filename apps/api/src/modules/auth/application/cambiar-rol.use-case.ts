import { Inject, Injectable } from '@nestjs/common';
import type { RolGestionable } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { quitaAdminActivo, validarCambioRol } from '../domain/politica-rol.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import type { Actor } from './enlaces-activacion.service.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';
import { RegistroRestriccionesRol } from './registro-restricciones-rol.js';
import { RevocarSesiones } from './revocar-sesiones.service.js';

/**
 * Cambio de rol por el admin (FR-024). El nuevo rol, el cierre de todas las sesiones del usuario
 * (FR-016, motivo CAMBIO_ROL) y ROL_CAMBIADO se confirman juntos; después del commit se borran las
 * marcas de Redis para que la siguiente petición del usuario reciba 401. Comparte con la suspensión
 * el bloqueo común y el recuento de admins activos: nunca se queda el sistema sin admins (R11b).
 *
 * Antes de cambiar el rol ejecuta las restricciones que otros módulos registraron (spec 002, FR-016:
 * un comerciante con puestos no cambia de rol), con la fila del usuario ya bloqueada.
 */
@Injectable()
export class CambiarRolUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    private readonly revocar: RevocarSesiones,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    private readonly restricciones: RegistroRestriccionesRol,
  ) {}

  async ejecutar(
    usuarioId: string,
    rolNuevo: RolGestionable,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<UsuarioPublico> {
    const { usuario, revocadas } = await this.transacciones.ejecutar(async (tx) => {
      // Primero el bloqueo común y después el de la fila, como en la suspensión (research R11b):
      // así se serializan con ella y entre sí, sin interbloqueos.
      await this.usuarios.bloquearGestionDeEstados(tx);
      const actual = await this.usuarios.buscarPorIdParaActualizar(usuarioId, tx);
      if (!actual) throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');

      const datos = { actorId: actor.id, usuarioId, rolActual: actual.rol, rolNuevo };
      const { cambia } = validarCambioRol(datos);
      if (!cambia) return { usuario: actual, revocadas: [] };
      await this.restricciones.comprobar({ usuarioId, rolActual: actual.rol, rolNuevo }, tx);
      if (quitaAdminActivo(actual, rolNuevo)) {
        validarCambioRol({
          ...datos,
          otrosAdminsActivos: await this.usuarios.contarAdminsActivos(usuarioId, tx),
        });
      }

      const cambiado = await this.usuarios.cambiarRol(usuarioId, rolNuevo, tx);
      const sesiones = await this.revocar.revocarTodas(usuarioId, 'CAMBIO_ROL', tx);
      await this.auditoria.registrar(
        {
          accion: 'ROL_CAMBIADO',
          actorId: actor.id,
          actorRol: actor.rol,
          entidadTipo: 'USUARIO',
          entidadId: usuarioId,
          resultado: 'OK',
          detalles: {
            rolAnterior: actual.rol,
            rolNuevo: cambiado.rol,
            sesionesCerradas: sesiones.length,
          },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return { usuario: cambiado, revocadas: sesiones };
    });

    await this.revocar.limpiarMarcas(revocadas);
    return sinContrasena(usuario);
  }
}
