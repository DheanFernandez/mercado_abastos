import { Inject, Injectable } from '@nestjs/common';
import type { RestablecerInput } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { AppException } from '../../../common/http/app-exception.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { PropositoToken } from '../domain/catalogos.js';
import { sha256Hex } from '../domain/hash-token.js';
import { CONTADOR_FALLOS, type ContadorFallos } from './ports/contador-fallos.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import {
  TOKENS_UN_USO_REPOSITORY,
  type TokensUnUsoRepository,
} from './ports/tokens-un-uso.repository.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';
import { RevocarSesiones } from './revocar-sesiones.service.js';

const ENLACE_INVALIDO = 'El enlace no es válido o ya venció. Pide uno nuevo.';

/**
 * Restablecimiento de la contraseña con el enlace de recuperación (H7, FR-019). En una sola
 * transacción: consume el enlace (consumo atómico, research R4), cambia la contraseña si la cuenta
 * sigue ACTIVA, cierra todas sus sesiones (motivo RESTABLECIMIENTO) y audita RECUPERACION_USADA. Si
 * algo falla, el enlace sigue sin usar. Después del commit se borran las marcas de Redis y se levanta
 * el bloqueo por intentos fallidos (FR-010); sin Redis, RECUPERACION_USADA hace de reinicio en el
 * respaldo con la auditoría (research R5).
 */
@Injectable()
export class RestablecerContrasenaUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(TOKENS_UN_USO_REPOSITORY) private readonly tokens: TokensUnUsoRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly revocar: RevocarSesiones,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    @Inject(CONTADOR_FALLOS) private readonly contador: ContadorFallos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async ejecutar(datos: RestablecerInput, ctx: ContextoPeticion): Promise<void> {
    // argon2 es lento a propósito: fuera de la transacción para no retener la conexión.
    const passwordHash = await this.hasher.hashear(datos.password);
    const ahora = this.reloj.ahora();

    const { usuario, revocadas } = await this.transacciones.ejecutar(async (tx) => {
      const usuarioId = await this.tokens.consumir(
        sha256Hex(datos.token),
        PropositoToken.RECUPERACION,
        ahora,
        tx,
      );
      // Usado, caducado, sustituido por otro o inexistente: la misma respuesta (FR-018).
      if (!usuarioId) throw new AppException('TOKEN_INVALIDO', ENLACE_INVALIDO);

      // La suspensión ya invalida los enlaces (FR-027); esta condición es la segunda barrera.
      const cambiado = await this.usuarios.restablecerContrasena(
        usuarioId,
        passwordHash,
        ahora,
        tx,
      );
      if (!cambiado) throw new AppException('TOKEN_INVALIDO', ENLACE_INVALIDO);

      const sesiones = await this.revocar.revocarTodas(usuarioId, 'RESTABLECIMIENTO', tx);
      await this.auditoria.registrar(
        {
          accion: 'RECUPERACION_USADA',
          actorId: cambiado.id,
          actorRol: cambiado.rol,
          entidadTipo: 'USUARIO',
          entidadId: cambiado.id,
          resultado: 'OK',
          detalles: { sesionesCerradas: sesiones.length },
          ip: ctx.ip,
          requestId: ctx.requestId,
        },
        tx,
      );
      return { usuario: cambiado, revocadas: sesiones };
    });

    await this.revocar.limpiarMarcas(revocadas);
    await this.contador.reiniciar(usuario.email);
  }
}
