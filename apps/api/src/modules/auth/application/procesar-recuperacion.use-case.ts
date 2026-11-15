import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { EstadoCuenta } from '@mercado/shared';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { EncolarCorreo } from '../../notifications/application/encolar-correo.js';
import { plantillaRecuperacion } from '../../notifications/application/plantillas/index.js';
import { PropositoToken } from '../domain/catalogos.js';
import { sha256Hex } from '../domain/hash-token.js';
import type { Usuario } from '../domain/usuario.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import {
  TOKENS_UN_USO_REPOSITORY,
  type TokensUnUsoRepository,
} from './ports/tokens-un-uso.repository.js';
import type { SolicitudRecuperacion } from './ports/cola-recuperacion.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Trabajo del worker de recuperación (H7, FR-018, research R4). Recibe el email normalizado y la IP y el `request_id`
 * de la petición, solo para auditar.
 *
 * Si la cuenta no existe o no está ACTIVA, solo audita y termina, sin efectos visibles. Para una
 * cuenta ACTIVA invalida el enlace vigente y guarda el nuevo (solo su SHA-256, FR-020), lo envía por
 * la cola de correo (`EncolarCorreo`, research R7) y audita sin el token (RB-12).
 *
 * Si el correo no puede encolarse lanza un error para que BullMQ reintente el trabajo con espera
 * creciente; cada reintento emite un enlace nuevo, que invalida el anterior. El mensaje del error no
 * incluye el email.
 */
@Injectable()
export class ProcesarRecuperacionUseCase {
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

  async ejecutar({ email, ip, requestId }: SolicitudRecuperacion): Promise<void> {
    const usuario = await this.usuarios.buscarPorEmail(email);
    // Pendiente, suspendida o inexistente: no se envía nada (FR-018, H7-6).
    const enviado = usuario?.estado === EstadoCuenta.ACTIVA;
    if (enviado) await this.enviarEnlace(usuario);
    await this.auditoria.registrar({
      accion: 'RECUPERACION_SOLICITADA',
      actorId: null,
      actorRol: null,
      entidadTipo: 'EMAIL',
      entidadId: email,
      resultado: 'OK',
      detalles: enviado ? { correo: 'ENCOLADO' } : {},
      ip,
      requestId,
    });
  }

  private async enviarEnlace(usuario: Usuario): Promise<void> {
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
    const resultado = await this.correo.encolar({
      para: usuario.email,
      ...plantillaRecuperacion({
        appWebUrl: this.config.APP_WEB_URL,
        nombre: usuario.nombre,
        token,
        minutosValidez: Math.round(ttl / 60),
      }),
    });
    if (resultado === 'NO_ENCOLADO') {
      throw new Error('El correo de recuperación no se pudo encolar; se reintentará');
    }
  }
}
