import type { EstadoPedido, EstadoSubpedido } from '@mercado/shared';

const BASE = 'inline-flex items-center rounded-control border px-2 py-0.5 text-xs font-semibold';
const VERDE = 'border-exito-borde bg-exito-fondo text-exito';
const ROJO = 'border-error-borde bg-error-fondo text-error';
const GRIS = 'border-borde bg-superficie text-secundario';
const AMBAR = 'border-pendiente-borde bg-pendiente-fondo text-pendiente';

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
