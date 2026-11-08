import { randomBytes } from 'node:crypto';
import { type BeforeApplicationShutdown, Inject, Injectable, Logger } from '@nestjs/common';
import { EstadoCuenta } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import {
  EncolarCorreo,
  type ResultadoEncolado,
} from '../../notifications/application/encolar-correo.js';
import { plantillaRecuperacion } from '../../notifications/application/plantillas/index.js';
import { PropositoToken } from '../domain/catalogos.js';
import { sha256Hex } from '../domain/hash-token.js';
import type { Usuario } from '../domain/usuario.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import {
  TOKENS_UN_USO_REPOSITORY,
  type TokensUnUsoRepository,
} from './ports/tokens-un-uso.repository.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Solicitud de un enlace de recuperación (H7, FR-017, FR-018).
 *
 * `solicitar` vuelve enseguida y el trabajo sigue en segundo plano (research R4, corrección del
 * 2026-11-08): la API responde siempre lo mismo y en el mismo tiempo, exista o no el email, porque
 * la respuesta sale antes de buscar la cuenta. Sin argon2 que domine el tiempo, como en el login,
 * emitir el enlace y encolar el correo solo para las cuentas ACTIVA revelaría cuáles existen.
 *
 * Para una cuenta ACTIVA: invalida el enlace vigente y guarda el nuevo (solo su SHA-256, FR-020) y,
 * después del commit, encola el correo. Si el correo no se encola, la solicitud no falla (principio
 * X): el usuario puede pedir otro. Todas las solicitudes se auditan sin el token (RB-12).
 */
@Injectable()
export class SolicitarRecuperacionUseCase implements BeforeApplicationShutdown {
  private readonly logger = new Logger(SolicitarRecuperacionUseCase.name);
  private readonly enCurso = new Set<Promise<void>>();

  constructor(
    @Inject(APP_CONFIG)
    private readonly config: Pick<AppConfig, 'APP_WEB_URL' | 'AUTH_RECOVERY_TTL_SECONDS'>,
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(TOKENS_UN_USO_REPOSITORY) private readonly tokens: TokensUnUsoRepository,
    private readonly correo: EncolarCorreo,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  /** `email` ya normalizado. Nunca lanza: los fallos quedan en el log. */
  solicitar(email: string, ctx: ContextoPeticion): void {
    const trabajo: Promise<void> = Promise.resolve()
      .then(() => this.procesar(email, ctx))
      .catch((error: unknown) => {
        // Sin el email ni el token: solo la causa.
        const motivo = error instanceof Error ? error.message || error.name : String(error);
        this.logger.error(`No se pudo procesar una solicitud de recuperación: ${motivo}`);
      })
      .finally(() => this.enCurso.delete(trabajo));
    this.enCurso.add(trabajo);
  }

  /** Espera a que terminen las solicitudes en curso (pruebas y cierre ordenado). */
  async esperarPendientes(): Promise<void> {
    while (this.enCurso.size > 0) await Promise.allSettled(this.enCurso);
  }

  /** Antes de cerrar la BD y Redis (onApplicationShutdown), para no cortar una solicitud a medias. */
  beforeApplicationShutdown(): Promise<void> {
    return this.esperarPendientes();
  }

  private async procesar(email: string, ctx: ContextoPeticion): Promise<void> {
    const usuario = await this.usuarios.buscarPorEmail(email);
    // Pendiente, suspendida o inexistente: no se envía nada (FR-018, H7-6).
    const correo =
      usuario?.estado === EstadoCuenta.ACTIVA ? await this.enviarEnlace(usuario) : null;
    await this.auditoria.registrar({
      accion: 'RECUPERACION_SOLICITADA',
      actorId: null,
      actorRol: null,
      entidadTipo: 'EMAIL',
      entidadId: email,
      resultado: 'OK',
      detalles: correo ? { correo } : {},
      ip: ctx.ip,
      requestId: ctx.requestId,
    });
  }

  private async enviarEnlace(usuario: Usuario): Promise<ResultadoEncolado> {
    const token = randomBytes(32).toString('base64url');
    const ahora = this.reloj.ahora();
    const ttl = this.config.AUTH_RECOVERY_TTL_SECONDS;
    await this.transacciones.ejecutar((tx) =>
      this.tokens.emitir(
        {
          usuarioId: usuario.id,
          proposito: PropositoToken.RECUPERACION,
          tokenHash: sha256Hex(token),
          enviadoA: usuario.email,
          expiraEn: new Date(ahora.getTime() + ttl * 1000),
        },
        ahora,
        tx,
      ),
    );
    return this.correo.encolar({
      para: usuario.email,
      ...plantillaRecuperacion({
        appWebUrl: this.config.APP_WEB_URL,
        nombre: usuario.nombre,
        token,
        minutosValidez: Math.round(ttl / 60),
      }),
    });
  }
}
