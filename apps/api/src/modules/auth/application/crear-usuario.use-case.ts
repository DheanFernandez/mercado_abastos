import { Inject, Injectable } from '@nestjs/common';
import { CreadoVia, type AltaUsuarioInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { estadoInicial } from '../domain/estado-cuenta.js';
import { esRolGestionable } from '../domain/rol.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import { EnlacesActivacion, type Actor } from './enlaces-activacion.service.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Alta de un comerciante, repartidor o admin (H5, FR-021, FR-022). La cuenta nace PENDIENTE de
 * activación y sin contraseña: el admin nunca la conoce ni la fija. La cuenta, el enlace y
 * USUARIO_CREADO se confirman juntos (FR-038); el correo se encola después del commit.
 */
@Injectable()
export class CrearUsuarioUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    private readonly enlaces: EnlacesActivacion,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
  ) {}

  async ejecutar(
    datos: AltaUsuarioInput,
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<UsuarioPublico> {
    // El esquema ya lo rechaza; esta comprobación (y el CHECK de la BD) es la segunda barrera.
    if (!esRolGestionable(datos.role)) {
      throw new ErrorDominio(
        'OPERACION_NO_PERMITIDA',
        'Los clientes se registran por sí mismos; el admin no puede crearlos.',
      );
    }

    const { usuario, token } = await this.transacciones.ejecutar(async (tx) => {
      const creado = await this.usuarios.insertar(
        {
          email: datos.email,
          nombre: datos.name,
          telefono: datos.phone,
          rol: datos.role,
          estado: estadoInicial('ALTA'),
          passwordHash: null,
          creadoVia: CreadoVia.ADMIN,
          creadoPor: actor.id,
          activadoEn: null,
        },
        tx,
      );
      const enlace = await this.enlaces.emitir(creado, tx);
      await this.auditoria.registrar(
        {
          accion: 'USUARIO_CREADO',
          actorId: actor.id,
          actorRol: actor.rol,
          entidadTipo: 'USUARIO',
          entidadId: creado.id,
          resultado: 'OK',
          detalles: { rol: creado.rol, via: 'admin' },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return { usuario: creado, token: enlace };
    });

    await this.enlaces.enviar(usuario, token, 'ACTIVACION_ENVIADA', actor, ctx);
    return sinContrasena(usuario);
  }
}
