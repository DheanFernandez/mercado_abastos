import type { EstadoPedido, EstadoSubpedido } from '@mercado/shared';

const BASE = 'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium';
const VERDE =
  'border-green-600/40 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300';
const ROJO = 'border-red-600/40 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300';
const GRIS =
  'border-black/15 bg-zinc-50 text-zinc-700 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-300';
const AMBAR =
  'border-amber-600/40 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300';

type Estado = EstadoPedido | EstadoSubpedido;

export const ROTULO_ESTADO_PEDIDO: Record<Estado, string> = {
  PENDIENTE: 'Pendiente',
  ACEPTADO: 'Aceptado',
  EN_PROCESO: 'En proceso',
  LISTO: 'Listo',
  RECOGIDO: 'Recogido',
  ENTREGADO: 'Entregado',
  CANCELADO: 'Cancelado',
  RECHAZADO: 'Rechazado',
};

const COLOR: Record<Estado, string> = {
  PENDIENTE: AMBAR,
  ACEPTADO: GRIS,
  EN_PROCESO: GRIS,
  LISTO: VERDE,
  RECOGIDO: VERDE,
  ENTREGADO: VERDE,
  CANCELADO: ROJO,
  RECHAZADO: ROJO,
};

/** Estado de un pedido (derivado) o de un subpedido, con texto además del color. */
export function InsigniaEstadoPedido({ estado }: { estado: Estado }) {
  return <span className={`${BASE} ${COLOR[estado]}`}>{ROTULO_ESTADO_PEDIDO[estado]}</span>;
}
