import { Inject, Injectable } from '@nestjs/common';
import { CreadoVia, Rol } from '@mercado/shared';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { estadoInicial } from '../domain/estado-cuenta.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

export interface DatosAdminInicial {
  /** Ya normalizado (FR-003). */
  email: string;
  nombre: string;
  telefono: string;
  contrasena: string;
}

export type ResultadoSemilla =
  | { resultado: 'CREADO'; usuario: UsuarioPublico }
  /** Ya había una cuenta con ese email (admin o no): no se cambia nada (FR-023). */
  | { resultado: 'EXISTENTE'; usuario: UsuarioPublico };

/**
 * Admin inicial (FR-023, research R11). Idempotente: `INSERT ... ON CONFLICT (email) DO NOTHING`, así
 * que volver a ejecutarlo nunca duplica la cuenta ni cambia su contraseña. La cuenta y USUARIO_CREADO
 * se confirman juntos (FR-038). No hay actor humano: `actor_id` queda nulo y `details.via = "seed"`.
 */
@Injectable()
export class SembrarAdminUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async ejecutar(datos: DatosAdminInicial): Promise<ResultadoSemilla> {
    const existente = await this.usuarios.buscarPorEmail(datos.email);
    if (existente) return { resultado: 'EXISTENTE', usuario: sinContrasena(existente) };

    const passwordHash = await this.hasher.hashear(datos.contrasena);
    const creado = await this.transacciones.ejecutar(async (tx) => {
      const usuario = await this.usuarios.insertarSiNoExiste(
        {
          email: datos.email,
          nombre: datos.nombre,
          telefono: datos.telefono,
          rol: Rol.ADMIN,
          estado: estadoInicial('SEMILLA'),
          passwordHash,
          creadoVia: CreadoVia.SEED,
          creadoPor: null,
          activadoEn: this.reloj.ahora(),
        },
        tx,
      );
      if (usuario) {
        await this.auditoria.registrar(
          {
            accion: 'USUARIO_CREADO',
            actorId: null,
            actorRol: null,
            entidadTipo: 'USUARIO',
            entidadId: usuario.id,
            resultado: 'OK',
            detalles: { rol: Rol.ADMIN, via: 'seed' },
          },
          tx,
        );
      }
      return usuario;
    });

    if (creado) return { resultado: 'CREADO', usuario: sinContrasena(creado) };
    // Otra ejecución simultánea lo creó entre la consulta y el INSERT.
    const otro = await this.usuarios.buscarPorEmail(datos.email);
    return { resultado: 'EXISTENTE', usuario: sinContrasena(otro!) };
  }
}
