import { Inject, Injectable } from '@nestjs/common';
import type { ActivarInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { AppException } from '../../../common/http/app-exception.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { PropositoToken } from '../domain/catalogos.js';
import { sha256Hex } from '../domain/hash-token.js';
import { AbrirSesion, type SesionAbierta } from './abrir-sesion.js';
import { CONTADOR_FALLOS, type ContadorFallos } from './ports/contador-fallos.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import {
  TOKENS_UN_USO_REPOSITORY,
  type TokensUnUsoRepository,
} from './ports/tokens-un-uso.repository.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

const ENLACE_INVALIDO = 'El enlace no es válido o ya venció. Pide al administrador uno nuevo.';

/**
 * Activación de una cuenta creada por el admin (H5, FR-021). En una sola transacción: consume el
 * enlace, define la contraseña, pasa la cuenta a ACTIVA, la audita y abre la sesión. Si algo falla,
 * el enlace sigue sin usar.
 */
@Injectable()
export class ActivarCuentaUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(TOKENS_UN_USO_REPOSITORY) private readonly tokens: TokensUnUsoRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    private readonly abrirSesion: AbrirSesion,
    @Inject(CONTADOR_FALLOS) private readonly contador: ContadorFallos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async ejecutar(datos: ActivarInput, ctx: ContextoPeticion): Promise<SesionAbierta> {
    // argon2 es lento a propósito: fuera de la transacción para no retener la conexión.
    const passwordHash = await this.hasher.hashear(datos.password);
    const ahora = this.reloj.ahora();

    const sesion = await this.transacciones.ejecutar(async (tx) => {
      const usuarioId = await this.tokens.consumir(
        sha256Hex(datos.token),
        PropositoToken.ACTIVACION,
        ahora,
        tx,
      );
      // Usado, caducado, sustituido por otro o inexistente: la misma respuesta (FR-021a).
      if (!usuarioId) throw new AppException('TOKEN_INVALIDO', ENLACE_INVALIDO);

      // La transición PENDIENTE_ACTIVACION → ACTIVA (máquina de estados de la cuenta) es
      // condicional en la BD; si la cuenta ya no está pendiente, se revierte el consumo.
      const usuario = await this.usuarios.activar(usuarioId, passwordHash, ahora, tx);
      if (!usuario) throw new AppException('TOKEN_INVALIDO', ENLACE_INVALIDO);

      const abierta = await this.abrirSesion.abrir(usuario, ctx, tx);
      await this.auditoria.registrar(
        {
          accion: 'CUENTA_ACTIVADA',
          actorId: usuario.id,
          actorRol: usuario.rol,
          entidadTipo: 'USUARIO',
          entidadId: usuario.id,
          resultado: 'OK',
          detalles: { sesionId: abierta.sesionId },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return abierta;
    });

    // Los fallos de login de una cuenta pendiente cuentan para el bloqueo; la activación lo
    // reinicia (research R5).
    await this.contador.reiniciar(sesion.usuario.email);
    await this.abrirSesion.marcar(sesion.sesionId);
    return sesion;
  }
}
