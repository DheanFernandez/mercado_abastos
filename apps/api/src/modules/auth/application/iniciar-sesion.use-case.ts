import { Inject, Injectable } from '@nestjs/common';
import { EstadoCuenta, type LoginInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { AppException } from '../../../common/http/app-exception.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import type { Usuario } from '../domain/usuario.js';
import { AbrirSesion, type SesionAbierta } from './abrir-sesion.js';
import { CONTADOR_FALLOS, type ContadorFallos } from './ports/contador-fallos.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/** Causa de un LOGIN_FALLIDO (data-model.md). Solo CREDENCIALES suma al bloqueo (research R5). */
type CausaFallo = 'CREDENCIALES' | 'BLOQUEO' | 'SUSPENDIDA' | 'PENDIENTE';

// FR-009: el mismo mensaje para email inexistente, contraseña incorrecta y cuenta pendiente.
const CREDENCIALES_INVALIDAS = 'Email o contraseña incorrectos.';

/**
 * Inicio de sesión (H1, FR-008 a FR-012). Orden de las comprobaciones:
 *
 * 1. Bloqueo por email (FR-010): rechaza aunque la contraseña sea correcta, sin calcular argon2.
 * 2. Contraseña, contra el hash real o contra uno ficticio si no hay (FR-009): mismo tiempo.
 * 3. Solo con la contraseña correcta se revela que la cuenta está suspendida (FR-012).
 */
@Injectable()
export class IniciarSesionUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    @Inject(CONTADOR_FALLOS) private readonly contador: ContadorFallos,
    private readonly abrirSesion: AbrirSesion,
  ) {}

  async ejecutar(datos: LoginInput, ctx: ContextoPeticion): Promise<SesionAbierta> {
    const usuario = await this.usuarios.buscarPorEmail(datos.email);

    const bloqueo = await this.contador.estado(datos.email, usuario?.id ?? null);
    if (bloqueo.bloqueado) {
      await this.auditarFallo(datos.email, usuario, 'BLOQUEO', ctx);
      throw new AppException(
        'CUENTA_BLOQUEADA_TEMPORALMENTE',
        'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.',
        { headers: { 'Retry-After': String(bloqueo.reintentarEnSegundos) } },
      );
    }

    const correcta = usuario?.passwordHash
      ? await this.hasher.verificar(usuario.passwordHash, datos.password)
      : await this.hasher.verificarFicticio(datos.password);

    if (!correcta) {
      // Una cuenta pendiente no tiene contraseña: responde como credenciales (FR-021a) y suma al
      // bloqueo como cualquier otro email, para no revelar que existe (research R5). La causa
      // PENDIENTE solo queda en la auditoría.
      const causa =
        usuario?.estado === EstadoCuenta.PENDIENTE_ACTIVACION ? 'PENDIENTE' : 'CREDENCIALES';
      await this.auditarFallo(datos.email, usuario, causa, ctx);
      await this.contador.registrarFallo(datos.email, usuario?.id ?? null);
      throw new AppException('CREDENCIALES_INVALIDAS', CREDENCIALES_INVALIDAS);
    }

    // Con contraseña correcta, `usuario` existe y tiene hash: ACTIVA o SUSPENDIDA.
    const cuenta = usuario!;
    if (cuenta.estado !== EstadoCuenta.ACTIVA) {
      await this.auditarFallo(datos.email, cuenta, 'SUSPENDIDA', ctx);
      throw new AppException(
        'CUENTA_SUSPENDIDA',
        'Tu cuenta está suspendida. Comunícate con la administración del mercado.',
      );
    }

    const sesion = await this.transacciones.ejecutar(async (tx) => {
      const abierta = await this.abrirSesion.abrir(cuenta, ctx, tx);
      await this.auditoria.registrar(
        {
          accion: 'LOGIN_OK',
          actorId: cuenta.id,
          actorRol: cuenta.rol,
          entidadTipo: 'USUARIO',
          entidadId: cuenta.id,
          resultado: 'OK',
          detalles: { sesionId: abierta.sesionId },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return abierta;
    });

    await this.contador.reiniciar(datos.email);
    await this.abrirSesion.marcar(sesion.sesionId);
    return sesion;
  }

  /** Rechazo: sin transacción, porque no hay ningún cambio que revertir (research R6). */
  private auditarFallo(
    email: string,
    usuario: Usuario | null,
    causa: CausaFallo,
    ctx: ContextoPeticion,
  ): Promise<void> {
    return this.auditoria.registrar({
      accion: 'LOGIN_FALLIDO',
      actorId: usuario?.id ?? null,
      actorRol: usuario?.rol ?? null,
      entidadTipo: 'EMAIL',
      entidadId: email,
      resultado: 'RECHAZADO',
      detalles: { causa },
      ip: ctx.ip,
      requestId: ctx.requestId,
    });
  }
}
