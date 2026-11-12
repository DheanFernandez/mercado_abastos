import { Inject, Injectable } from '@nestjs/common';
import { CreadoVia, Rol, type RegistroInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { estadoInicial } from '../domain/estado-cuenta.js';
import { AbrirSesion, type SesionAbierta } from './abrir-sesion.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Registro de un cliente (H1, FR-004 a FR-007). La cuenta, su auditoría y la sesión se crean en la
 * misma transacción (FR-038): o queda todo o no queda nada.
 */
@Injectable()
export class RegistrarUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    private readonly abrirSesion: AbrirSesion,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async ejecutar(datos: RegistroInput, ctx: ContextoPeticion): Promise<SesionAbierta> {
    // argon2 es lento a propósito: fuera de la transacción para no retener la conexión.
    const passwordHash = await this.hasher.hashear(datos.password);

    const sesion = await this.transacciones.ejecutar(async (tx) => {
      // FR-006: el rol y el estado no salen de la petición. UNIQUE(email) resuelve los registros
      // simultáneos con el mismo email (EMAIL_EN_USO).
      const usuario = await this.usuarios.insertar(
        {
          email: datos.email,
          nombre: datos.name,
          telefono: datos.phone,
          rol: Rol.CLIENTE,
          estado: estadoInicial('REGISTRO'),
          passwordHash,
          creadoVia: CreadoVia.AUTORREGISTRO,
          creadoPor: null,
          activadoEn: this.reloj.ahora(),
        },
        tx,
      );
      await this.auditoria.registrar(
        {
          accion: 'REGISTRO',
          actorId: usuario.id,
          actorRol: usuario.rol,
          entidadTipo: 'USUARIO',
          entidadId: usuario.id,
          resultado: 'OK',
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return this.abrirSesion.abrir(usuario, ctx, tx);
    });

    await this.abrirSesion.marcar(sesion.sesionId);
    return sesion;
  }
}
