// Reglas del movimiento de inventario (specs 005+006, data-model.md). Sin dependencias de framework.
// Cantidades en milésimas enteras: nunca se suman ni se comparan como flotantes.

export type TipoMovimiento = 'DESCUENTO' | 'DEVOLUCION';

export interface Movimiento {
  tipo: TipoMovimiento;
  cantidadMilesimas: number;
  antesMilesimas: number;
  despuesMilesimas: number;
  motivo: string;
}

/** Stock resultante de aplicar el movimiento; lanza si dejaría el stock negativo (RB-03). */
export function stockDespues(
  tipo: TipoMovimiento,
  antesMilesimas: number,
  cantidadMilesimas: number,
): number {
  if (!Number.isInteger(antesMilesimas) || !Number.isInteger(cantidadMilesimas)) {
    throw new Error('Las cantidades deben ser milésimas enteras.');
  }
  if (cantidadMilesimas <= 0) throw new Error('La cantidad del movimiento debe ser positiva.');
  const despues =
    tipo === 'DESCUENTO' ? antesMilesimas - cantidadMilesimas : antesMilesimas + cantidadMilesimas;
  if (despues < 0) throw new Error('El stock no puede quedar negativo.');
  return despues;
}

/** El movimiento es coherente con su tipo (lo mismo que exige el `CHECK` de la BD). */
export function movimientoEsCoherente(m: Movimiento): boolean {
  try {
    return (
      stockDespues(m.tipo, m.antesMilesimas, m.cantidadMilesimas) === m.despuesMilesimas &&
      m.motivo.length >= 3 &&
      m.motivo.length <= 300
    );
  } catch {
    return false;
  }
}

/** Motivo del movimiento de devolución (mismo texto que escribe `cambiar_estado_subpedido`). */
export function motivoDeDevolucion(
  causa: 'CANCELADO' | 'RECHAZADO',
  motivoRechazo?: string,
): string {
  return causa === 'CANCELADO'
    ? 'Cancelación del cliente'
    : `Rechazado: ${motivoRechazo ?? ''}`.trim();
}
