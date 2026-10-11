import type { EntradaHistorialEstado } from '../../domain/historial-estado.js';

/** Historial de suspensiones y reactivaciones (`account_status_log`, FR-026). */
export interface HistorialEstadoRepository {
  /** Del más antiguo al más reciente. */
  listarPorUsuario(usuarioId: string): Promise<EntradaHistorialEstado[]>;
}

export const HISTORIAL_ESTADO_REPOSITORY = Symbol('HISTORIAL_ESTADO_REPOSITORY');
