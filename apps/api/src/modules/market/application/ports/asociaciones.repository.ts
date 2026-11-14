import type { DbTx } from '../../../../database/transaction.js';
import type { Asociacion } from '../../domain/tipos.js';

export interface AsociacionesRepository {
  /** Abre la asociación vigente del puesto. El índice único parcial impide dos (FR-011, FR-015). */
  abrir(
    datos: { puestoId: string; comercianteId: string; asignadoPor: string; motivo: string | null },
    tx: DbTx,
  ): Promise<void>;
  /** Cierra la asociación vigente del puesto con su motivo. */
  cerrarVigente(
    puestoId: string,
    datos: { cerradoPor: string; motivo: string },
    tx: DbTx,
  ): Promise<void>;
  /** Asociaciones vigentes del comerciante (FR-016). */
  contarVigentesDeComerciante(comercianteId: string, tx: DbTx): Promise<number>;
  /** Historial del puesto, la más reciente primero (FR-017). */
  historial(puestoId: string): Promise<Asociacion[]>;
}

export const ASOCIACIONES_REPOSITORY = Symbol('ASOCIACIONES_REPOSITORY');
