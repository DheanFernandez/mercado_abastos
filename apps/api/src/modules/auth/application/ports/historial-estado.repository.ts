import type { DbTx } from '../../../../database/transaction.js';
import type { AccionEstado } from '../../domain/catalogos.js';
import type { EntradaHistorialEstado } from '../../domain/historial-estado.js';

export interface NuevaEntradaHistorial {
  usuarioId: string;
  accion: AccionEstado;
  motivo: string;
  adminId: string;
}

/** Historial de suspensiones y reactivaciones (`account_status_log`, FR-026). */
export interface HistorialEstadoRepository {
  /** Del más antiguo al más reciente. */
  listarPorUsuario(usuarioId: string): Promise<EntradaHistorialEstado[]>;
  /** En la transacción de la suspensión o la reactivación (FR-038). */
  registrar(entrada: NuevaEntradaHistorial, tx: DbTx): Promise<void>;
}

export const HISTORIAL_ESTADO_REPOSITORY = Symbol('HISTORIAL_ESTADO_REPOSITORY');
