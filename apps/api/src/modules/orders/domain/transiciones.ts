import type { AccionSubpedido, EstadoSubpedido } from '@mercado/shared';

// Máquina de estados del subpedido (specs 005+006+008+009, FR-016, data-model.md). Las acciones del repartidor viven
// en `entrega.ts`. Sin dependencias de
// framework. La función SQL `cambiar_estado_subpedido` repite esta misma tabla: una prueba exhaustiva
// (pedidos-transiciones.e2e-spec.ts) comprueba que ambas coinciden.

export type RolDeTransicion = 'CLIENTE' | 'COMERCIANTE';

interface Transicion {
  desde: EstadoSubpedido;
  accion: AccionSubpedido;
  rol: RolDeTransicion;
  hacia: EstadoSubpedido;
}

export const TRANSICIONES: readonly Transicion[] = [
  { desde: 'PENDIENTE', accion: 'ACEPTAR', rol: 'COMERCIANTE', hacia: 'ACEPTADO' },
  { desde: 'PENDIENTE', accion: 'RECHAZAR', rol: 'COMERCIANTE', hacia: 'RECHAZADO' },
  // Spec 008: el rechazo también es posible desde ACEPTADO y LISTO se alcanza directo desde PENDIENTE.
  { desde: 'ACEPTADO', accion: 'RECHAZAR', rol: 'COMERCIANTE', hacia: 'RECHAZADO' },
  { desde: 'PENDIENTE', accion: 'MARCAR_LISTO', rol: 'COMERCIANTE', hacia: 'LISTO' },
  { desde: 'PENDIENTE', accion: 'CANCELAR', rol: 'CLIENTE', hacia: 'CANCELADO' },
  { desde: 'ACEPTADO', accion: 'MARCAR_LISTO', rol: 'COMERCIANTE', hacia: 'LISTO' },
  // Spec 009: LISTO → RECOGIDO y RECOGIDO → ENTREGADO son del repartidor (`recoger_subpedido`, `entregar_pedido`);
  // el comerciante ya no entrega y un RECOGIDO no admite rechazo ni cancelación.
];

/** Estados finales: no admiten ninguna transición. */
export const ESTADOS_FINALES: readonly EstadoSubpedido[] = ['ENTREGADO', 'CANCELADO', 'RECHAZADO'];

/** Estado al que lleva la acción desde `estado` para ese rol, o `null` si no está permitida. */
export function resolverTransicion(
  estado: EstadoSubpedido,
  accion: AccionSubpedido,
  rol: RolDeTransicion,
): EstadoSubpedido | null {
  return (
    TRANSICIONES.find((t) => t.desde === estado && t.accion === accion && t.rol === rol)?.hacia ??
    null
  );
}

/** Cancelar y rechazar devuelven el stock en la misma transacción (FR-017). */
export const devuelveStock = (nuevo: EstadoSubpedido): boolean =>
  nuevo === 'CANCELADO' || nuevo === 'RECHAZADO';
