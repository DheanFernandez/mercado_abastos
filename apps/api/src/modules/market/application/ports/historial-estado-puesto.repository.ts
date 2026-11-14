import type { EstadoPuesto } from '@mercado/shared';
import type { DbTx } from '../../../../database/transaction.js';
import type { CausaCambioEstado } from '../../domain/tipos.js';

export interface CambioEstadoPuesto {
  puestoId: string;
  de: EstadoPuesto;
  a: EstadoPuesto;
  motivo: string | null;
  causa: CausaCambioEstado;
  adminId: string;
}

export interface HistorialEstadoPuestoRepository {
  registrar(cambio: CambioEstadoPuesto, tx: DbTx): Promise<void>;
}

export const HISTORIAL_ESTADO_PUESTO_REPOSITORY = Symbol('HISTORIAL_ESTADO_PUESTO_REPOSITORY');
