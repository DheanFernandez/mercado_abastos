import { Inject, Injectable } from '@nestjs/common';
import type { DbTx } from '../../../database/transaction.js';
import type { MotivoRevocacion } from '../domain/catalogos.js';
import { RELOJ, type Reloj } from './ports/reloj.js';
import { SESSION_CACHE, type SessionCache } from './ports/session-cache.js';
import { SESIONES_REPOSITORY, type SesionesRepository } from './ports/sesiones.repository.js';

/**
 * Cierre de sesiones (FR-013, FR-016). Se revoca en la transacción del caso de uso y, después del
 * commit, `limpiarMarcas` borra las marcas `sess:{sid}` para que la siguiente petición vaya a
 * PostgreSQL y reciba 401. Si Redis no responde, las marcas caducan solas en 60 s (ADR-008).
 *
 * Lo usan logout y reúso de refresh (H4), y después suspensión, cambio de rol, restablecimiento y
 * cambio de contraseña (H5–H8).
 */
@Injectable()
export class RevocarSesiones {
  constructor(
    @Inject(SESIONES_REPOSITORY) private readonly sesiones: SesionesRepository,
    @Inject(SESSION_CACHE) private readonly cache: SessionCache,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  /** Devuelve `[sesionId]` si la sesión estaba abierta, o `[]` si ya estaba cerrada. */
  async revocarUna(sesionId: string, motivo: MotivoRevocacion, tx: DbTx): Promise<string[]> {
    const revocada = await this.sesiones.revocar(sesionId, motivo, this.reloj.ahora(), tx);
    return revocada ? [sesionId] : [];
  }

  /** Con `exceptoSesionId`, esa sesión sigue abierta (cambio de contraseña, FR-029). */
  revocarTodas(
    usuarioId: string,
    motivo: MotivoRevocacion,
    tx: DbTx,
    exceptoSesionId?: string,
  ): Promise<string[]> {
    const ahora = this.reloj.ahora();
    return exceptoSesionId === undefined
      ? this.sesiones.revocarTodas(usuarioId, motivo, ahora, tx)
      : this.sesiones.revocarTodas(usuarioId, motivo, ahora, tx, exceptoSesionId);
  }

  /** Después del commit. Nunca lanza. */
  async limpiarMarcas(sesionIds: string[]): Promise<void> {
    if (sesionIds.length > 0) await this.cache.borrar(sesionIds);
  }
}
