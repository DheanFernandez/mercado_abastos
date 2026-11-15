import { Inject, Injectable } from '@nestjs/common';
import type { CorreccionUsuarioInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { calcularCorreccion } from '../domain/politica-correccion.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import { EnlacesActivacion, type Actor } from './enlaces-activacion.service.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Corrección de nombre, teléfono o email por el admin (FR-025a). Si cambia el email (solo en una
 * cuenta pendiente), el enlace anterior se invalida y se envía uno nuevo al email corregido; el
 * email anterior queda libre. Los cambios y USUARIO_CORREGIDO se confirman juntos (FR-038).
 */
@Injectable()
export class CorregirUsuarioUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    private readonly enlaces: EnlacesActivacion,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
  ) {}

  async ejecutar(
    usuarioId: string,
    datos: CorreccionUsuarioInput,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<UsuarioPublico> {
    const { usuario, token } = await this.transacciones.ejecutar(async (tx) => {
      const actual = await this.usuarios.buscarPorIdParaActualizar(usuarioId, tx);
      if (!actual) throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');

      const { cambios, cambiaEmail } = calcularCorreccion(actual, datos);
      if (Object.keys(cambios).length === 0) return { usuario: actual, token: null };

      const corregido = await this.usuarios.corregir(
        usuarioId,
        {
          ...(cambios.name && { nombre: cambios.name.despues }),
          ...(cambios.phone && { telefono: cambios.phone.despues }),
          ...(cambios.email && { email: cambios.email.despues }),
        },
        tx,
      );
      const enlace = cambiaEmail ? await this.enlaces.emitir(corregido, tx) : null;
      await this.auditoria.registrar(
        {
          accion: 'USUARIO_CORREGIDO',
          actorId: actor.id,
          actorRol: actor.rol,
          entidadTipo: 'USUARIO',
          entidadId: usuarioId,
          resultado: 'OK',
          detalles: { cambios },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return { usuario: corregido, token: enlace };
    });

    if (token) await this.enlaces.enviar(usuario, token, 'ACTIVACION_REENVIADA', actor, ctx);
    return sinContrasena(usuario);
  }
}
