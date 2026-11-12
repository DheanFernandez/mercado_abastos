import { Inject, Injectable } from '@nestjs/common';
import type { PerfilInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { calcularCorreccion } from '../domain/politica-correccion.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Edición del propio nombre y teléfono (H8, FR-028). Opera sobre el id de la sesión, nunca sobre uno
 * enviado por el cliente. El email y el rol no llegan aquí: el esquema estricto los rechaza. Reutiliza la
 * regla de corrección del admin (`calcularCorreccion`); el cambio y su auditoría (USUARIO_CORREGIDO con el
 * propio usuario como actor, research R14) se confirman juntos.
 */
@Injectable()
export class EditarPerfilUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
  ) {}

  async ejecutar(
    usuarioId: string,
    datos: PerfilInput,
    ctx: ContextoPeticion,
  ): Promise<UsuarioPublico> {
    return this.transacciones.ejecutar(async (tx) => {
      const actual = await this.usuarios.buscarPorIdParaActualizar(usuarioId, tx);
      if (!actual) throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');

      const { cambios } = calcularCorreccion(actual, datos);
      if (Object.keys(cambios).length === 0) return sinContrasena(actual);

      const editado = await this.usuarios.corregir(
        usuarioId,
        {
          ...(cambios.name && { nombre: cambios.name.despues }),
          ...(cambios.phone && { telefono: cambios.phone.despues }),
        },
        tx,
      );
      await this.auditoria.registrar(
        {
          accion: 'USUARIO_CORREGIDO',
          actorId: usuarioId,
          actorRol: actual.rol,
          entidadTipo: 'USUARIO',
          entidadId: usuarioId,
          resultado: 'OK',
          detalles: { cambios },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return sinContrasena(editado);
    });
  }
}
