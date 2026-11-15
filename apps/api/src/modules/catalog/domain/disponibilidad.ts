import { KILO_MINIMO_MILESIMAS, UNIDAD_MINIMA_MILESIMAS, type ModoVenta } from '@mercado/shared';

/**
 * "Disponible" si el stock alcanza la cantidad mínima de compra del modo (1 unidad o 0,25 kg); con menos
 * figura "Agotado" aunque el stock no sea cero (spec, supuestos del plan). Nunca se expone el stock.
 */
export function estaDisponible(modo: ModoVenta, stockMilesimas: number): boolean {
  return stockMilesimas >= (modo === 'POR_KILO' ? KILO_MINIMO_MILESIMAS : UNIDAD_MINIMA_MILESIMAS);
}
