import type { EstadoPedido, EstadoSubpedido } from '@mercado/shared';

/**
 * Estado general del pedido, derivado de sus subpedidos (FR-018, research R7). "Vigente" es todo
 * subpedido que no está CANCELADO ni RECHAZADO.
 *
 * 1. Sin vigentes → CANCELADO.
 * 2. Todos los vigentes ENTREGADO → ENTREGADO.
 * 3. Todos LISTO o ENTREGADO (al menos uno LISTO) → LISTO.
 * 4. Todos PENDIENTE → PENDIENTE.
 * 5. Otro caso (avance parcial) → EN_PROCESO.
 */
export function derivarEstadoPedido(subpedidos: readonly EstadoSubpedido[]): EstadoPedido {
  const vigentes = subpedidos.filter((e) => e !== 'CANCELADO' && e !== 'RECHAZADO');
  if (vigentes.length === 0) return 'CANCELADO';
  if (vigentes.every((e) => e === 'ENTREGADO')) return 'ENTREGADO';
  if (vigentes.every((e) => e === 'LISTO' || e === 'ENTREGADO')) return 'LISTO';
  if (vigentes.every((e) => e === 'PENDIENTE')) return 'PENDIENTE';
  return 'EN_PROCESO';
}
