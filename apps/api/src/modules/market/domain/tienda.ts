import type { EstadoCuenta, EstadoPuesto, MotivoCerrada } from '@mercado/shared';

// Reglas de la tienda virtual (FR-021, FR-022, research R6). Funciones puras.

export interface SituacionTienda {
  /** La tienda está marcada como abierta por el comerciante. */
  marcadaAbierta: boolean;
  estadoPuesto: EstadoPuesto;
  tieneComerciante: boolean;
  /** Estado de la cuenta del comerciante (spec 001); null si el puesto no tiene comerciante. */
  estadoCuenta: EstadoCuenta | null;
}

/**
 * Por qué la tienda no cuenta como abierta, o null si cuenta como abierta. Prevalecen los motivos del
 * puesto, después los de la cuenta del comerciante y, por último, que esté marcada como cerrada.
 */
export function motivoCerrada(s: SituacionTienda): MotivoCerrada | null {
  if (s.estadoPuesto === 'SUSPENDIDO') return 'PUESTO_SUSPENDIDO';
  if (!s.tieneComerciante) return 'SIN_COMERCIANTE';
  if (s.estadoPuesto === 'INACTIVO') return 'PUESTO_INACTIVO';
  if (s.estadoCuenta === 'SUSPENDIDA') return 'COMERCIANTE_SUSPENDIDO';
  if (s.estadoCuenta !== 'ACTIVA') return 'COMERCIANTE_PENDIENTE';
  if (!s.marcadaAbierta) return 'MARCADA_CERRADA';
  return null;
}

/** FR-022: marcada como abierta, puesto ACTIVO y cuenta del comerciante ACTIVA. */
export function abiertaEfectiva(s: SituacionTienda): boolean {
  return motivoCerrada(s) === null;
}
