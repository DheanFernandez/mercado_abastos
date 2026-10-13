import { Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, type SQL } from 'drizzle-orm';
import type { DbTx } from '../../../database/transaction.js';
import type {
  NuevoTokenUnUso,
  TokensUnUsoRepository,
} from '../application/ports/tokens-un-uso.repository.js';
import type { PropositoToken } from '../domain/catalogos.js';
import { authOneTimeTokens } from './schema.js';

const t = authOneTimeTokens;

/** Enlaces pendientes: ni usados ni invalidados (aunque estén caducados). */
const pendientes = (...condiciones: SQL[]) =>
  and(isNull(t.usedAt), isNull(t.invalidatedAt), ...condiciones);

/**
 * Enlaces de activación y recuperación (`auth_one_time_tokens`). Solo se guarda el SHA-256 del token
 * (FR-020). El índice único parcial `(user_id, purpose) WHERE used_at IS NULL AND invalidated_at IS
 * NULL` garantiza en la BD que solo el último enlace emitido es válido (FR-018, FR-021a).
 */
@Injectable()
export class DrizzleTokensUnUsoRepository implements TokensUnUsoRepository {
  async emitir(token: NuevoTokenUnUso, ahora: Date, tx: DbTx): Promise<void> {
    await this.invalidarPendientes(token.usuarioId, token.proposito, ahora, tx);
    await tx.insert(t).values({
      userId: token.usuarioId,
      purpose: token.proposito,
      tokenHash: token.tokenHash,
      sentTo: token.enviadoA,
      createdAt: ahora,
      expiresAt: token.expiraEn,
    });
  }

  async consumir(
    tokenHash: string,
    proposito: PropositoToken,
    ahora: Date,
    tx: DbTx,
  ): Promise<string | null> {
    // Consumo atómico (research R4): dos peticiones con el mismo enlace no pueden usarlo las dos;
    // la segunda espera el commit de la primera y ya no encuentra la fila.
    const [fila] = await tx
      .update(t)
      .set({ usedAt: ahora })
      .where(
        pendientes(eq(t.tokenHash, tokenHash), eq(t.purpose, proposito), gt(t.expiresAt, ahora)),
      )
      .returning({ usuarioId: t.userId });
    return fila?.usuarioId ?? null;
  }

  async invalidarPendientes(
    usuarioId: string,
    proposito: PropositoToken | null,
    ahora: Date,
    tx: DbTx,
  ): Promise<void> {
    await tx
      .update(t)
      .set({ invalidatedAt: ahora })
      .where(pendientes(eq(t.userId, usuarioId), ...(proposito ? [eq(t.purpose, proposito)] : [])));
  }
}
