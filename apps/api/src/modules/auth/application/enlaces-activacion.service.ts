import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Rol } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import type { DbTx } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import {
  EncolarCorreo,
  type ResultadoEncolado,
} from '../../notifications/application/encolar-correo.js';
import { plantillaActivacion } from '../../notifications/application/plantillas/index.js';
import { PropositoToken } from '../domain/catalogos.js';
import { sha256Hex } from '../domain/hash-token.js';
import type { Usuario } from '../domain/usuario.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import {
  TOKENS_UN_USO_REPOSITORY,
  type TokensUnUsoRepository,
} from './ports/tokens-un-uso.repository.js';

/** Quién hace la acción: el admin autenticado (FR-035). */
export interface Actor {
  id: string;
  rol: Rol;
}

/**
 * Enlaces de activación (FR-021, FR-021a, FR-025a) en dos pasos:
 *
 * 1. `emitir`, dentro de la transacción del caso de uso: invalida el enlace vigente y guarda el
 *    nuevo (solo su SHA-256, FR-020). Devuelve el token en claro, que solo viaja en el correo.
 * 2. `enviar`, después del commit (research R7): encola el correo y audita el envío con el
 *    resultado del encolado. Si Redis falla, el correo queda NO_ENCOLADO y la operación no falla
 *    (principio X): el admin puede reenviar el enlace.
 */
@Injectable()
export class EnlacesActivacion {
  private readonly logger = new Logger(EnlacesActivacion.name);

  constructor(
    @Inject(APP_CONFIG)
    private readonly config: Pick<AppConfig, 'APP_WEB_URL' | 'AUTH_ACTIVATION_TTL_SECONDS'>,
    @Inject(TOKENS_UN_USO_REPOSITORY) private readonly tokens: TokensUnUsoRepository,
    private readonly correo: EncolarCorreo,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async emitir(usuario: Pick<Usuario, 'id' | 'email'>, tx: DbTx): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const ahora = this.reloj.ahora();
    await this.tokens.emitir(
      {
        usuarioId: usuario.id,
        proposito: PropositoToken.ACTIVACION,
        tokenHash: sha256Hex(token),
        enviadoA: usuario.email,
        expiraEn: new Date(ahora.getTime() + this.config.AUTH_ACTIVATION_TTL_SECONDS * 1000),
      },
      ahora,
      tx,
    );
    return token;
  }

  async enviar(
    usuario: Pick<Usuario, 'id' | 'email' | 'nombre'>,
    token: string,
    accion: 'ACTIVACION_ENVIADA' | 'ACTIVACION_REENVIADA',
    actor: Actor,
    ctx: ContextoPeticion,
  ): Promise<ResultadoEncolado> {
    const resultado = await this.correo.encolar({
      para: usuario.email,
      ...plantillaActivacion({
        appWebUrl: this.config.APP_WEB_URL,
        nombre: usuario.nombre,
        token,
        horasValidez: Math.round(this.config.AUTH_ACTIVATION_TTL_SECONDS / 3600),
      }),
    });
    try {
      await this.auditoria.registrar({
        accion,
        actorId: actor.id,
        actorRol: actor.rol,
        entidadTipo: 'USUARIO',
        entidadId: usuario.id,
        resultado: 'OK',
        detalles: { correo: resultado, enviadoA: usuario.email },
        ip: ctx.ip,
        requestId: ctx.requestId,
      });
    } catch (error) {
      // La cuenta y el enlace ya están confirmados: responder con error haría creer al admin que
      // el alta falló. Queda en el log para revisarlo.
      const motivo = error instanceof Error ? error.message || error.name : String(error);
      this.logger.error(`No se pudo auditar ${accion} del usuario ${usuario.id}: ${motivo}`);
    }
    return resultado;
  }
}
