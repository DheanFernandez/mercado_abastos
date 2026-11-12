import type { AccionEstado } from './catalogos.js';

/** Una suspensión o reactivación de la cuenta, con su motivo y el admin que la hizo (FR-026). */
export interface EntradaHistorialEstado {
  accion: AccionEstado;
  motivo: string;
  adminId: string;
  fecha: Date;
}
