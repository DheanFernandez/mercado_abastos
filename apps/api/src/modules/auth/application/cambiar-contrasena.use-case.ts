import { Inject, Injectable } from '@nestjs/common';
import { EstadoCuenta, type CambioContrasenaInput, type Rol } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { AppException } from '../../../common/http/app-exception.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { CONTADOR_FALLOS, type ContadorFallos } from './ports/contador-fallos.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';
import { RevocarSesiones } from './revocar-sesiones.service.js';

/** Quién cambia la contraseña: la sesión autenticada, nunca un id enviado por el cliente. */
export interface ActorSesion {
  id: string;
  rol: Rol;
  sesionId: string;
}

const SESION_NO_VALIDA = 'Tu sesión ya no es válida. Inicia sesión de nuevo.';

/**
 * Cambio de contraseña indicando la actual (H8, FR-029). Orden:
 *
 * 1. Bloqueo por email (FR-010): rechaza sin verificar nada si la cuenta está bloqueada.
 * 2. Contraseña actual: si es incorrecta suma al bloqueo (research R5), se audita como
 *    CONTRASENA_CAMBIADA rechazado con causa CONTRASENA_ACTUAL (sobre el EMAIL, como cuenta el respaldo
 *    sin Redis) y responde CONTRASENA_ACTUAL_INCORRECTA.
 * 3. En una transacción: nueva contraseña, cierre de las demás sesiones (la actual sigue abierta) y
 *    auditoría CONTRASENA_CAMBIADA. Después del commit se borran las marcas de Redis.
 */
@Injectable()
export class CambiarContrasenaUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly revocar: RevocarSesiones,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    @Inject(CONTADOR_FALLOS) private readonly contador: ContadorFallos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async ejecutar(
    actor: ActorSesion,
    datos: CambioContrasenaInput,
    ctx: ContextoPeticion,
  ): Promise<void> {
    const usuario = await this.usuarios.buscarPorId(actor.id);
    // El guard ya exige una sesión de una cuenta ACTIVA; esta es la segunda barrera.
    if (!usuario?.passwordHash || usuario.estado !== EstadoCuenta.ACTIVA) {
      throw new AppException('SESION_INVALIDA', SESION_NO_VALIDA);
    }

    const bloqueo = await this.contador.estado(usuario.email, usuario.id);
    if (bloqueo.bloqueado) {
      throw new AppException(
        'CUENTA_BLOQUEADA_TEMPORALMENTE',
        'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.',
        { headers: { 'Retry-After': String(bloqueo.reintentarEnSegundos) } },
      );
    }

    if (!(await this.hasher.verificar(usuario.passwordHash, datos.currentPassword))) {
      await this.auditoria.registrar({
        accion: 'CONTRASENA_CAMBIADA',
        actorId: usuario.id,
        actorRol: usuario.rol,
        entidadTipo: 'EMAIL',
        entidadId: usuario.email,
        resultado: 'RECHAZADO',
        detalles: { causa: 'CONTRASENA_ACTUAL' },
        ip: ctx.ip,
        requestId: ctx.requestId,
      });
      await this.contador.registrarFallo(usuario.email, usuario.id);
      throw new AppException(
        'CONTRASENA_ACTUAL_INCORRECTA',
        'La contraseña actual no es correcta.',
      );
    }

    // argon2 es lento a propósito: fuera de la transacción para no retener la conexión.
    const passwordHash = await this.hasher.hashear(datos.newPassword);
    const ahora = this.reloj.ahora();

    const revocadas = await this.transacciones.ejecutar(async (tx) => {
      // Misma actualización que el restablecimiento (solo si la cuenta sigue ACTIVA).
      const cambiado = await this.usuarios.restablecerContrasena(
        usuario.id,
        passwordHash,
        ahora,
        tx,
      );
      if (!cambiado) throw new AppException('SESION_INVALIDA', SESION_NO_VALIDA);

      const sesiones = await this.revocar.revocarTodas(
        usuario.id,
        'CAMBIO_CONTRASENA',
        tx,
        actor.sesionId,
      );
      await this.auditoria.registrar(
        {
          accion: 'CONTRASENA_CAMBIADA',
          actorId: usuario.id,
          actorRol: usuario.rol,
          entidadTipo: 'USUARIO',
          entidadId: usuario.id,
          resultado: 'OK',
          detalles: { sesionesCerradas: sesiones.length },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return sesiones;
    });

    await this.revocar.limpiarMarcas(revocadas);
  }
}
