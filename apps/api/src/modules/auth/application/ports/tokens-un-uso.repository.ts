import type { DbTx } from '../../../../database/transaction.js';
import type { PropositoToken } from '../../domain/catalogos.js';

export interface NuevoTokenUnUso {
  usuarioId: string;
  proposito: PropositoToken;
  /** SHA-256 en hex del token del enlace (FR-020). */
  tokenHash: string;
  enviadoA: string;
  expiraEn: Date;
}

/** Enlaces de activación y recuperación (FR-018, FR-021, FR-021a). */
export interface TokensUnUsoRepository {
  /** Invalida los enlaces vigentes del mismo usuario y propósito y guarda el nuevo. */
  emitir(token: NuevoTokenUnUso, ahora: Date, tx: DbTx): Promise<void>;
  /** Consumo atómico: devuelve el usuario si el enlace era válido, o `null`. */
  consumir(
    tokenHash: string,
    proposito: PropositoToken,
    ahora: Date,
    tx: DbTx,
  ): Promise<string | null>;
  /** Invalida los enlaces pendientes del usuario (todos los propósitos si no se indica). */
  invalidarPendientes(
    usuarioId: string,
    proposito: PropositoToken | null,
    ahora: Date,
    tx: DbTx,
  ): Promise<void>;
}

export const TOKENS_UN_USO_REPOSITORY = Symbol('TOKENS_UN_USO_REPOSITORY');
