import type { EstadoPago } from '@mercado/shared';

const BASE = 'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium';
const VERDE =
  'border-green-600/40 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300';
const ROJO = 'border-red-600/40 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300';
const GRIS =
  'border-black/15 bg-zinc-50 text-zinc-700 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-300';
const AMBAR =
  'border-amber-600/40 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300';

/** Texto de cada estado de pago (siempre con texto además del color). `NO_APLICA` no muestra etiqueta. */
export const ROTULO_ESTADO_PAGO: Record<EstadoPago, string> = {
  NO_APLICA: 'Sin pago en línea',
  PENDIENTE_PAGO: 'Pago pendiente',
  PAGADO: 'Pagado',
  RECHAZADO_PAGO: 'Pago rechazado',
  EXPIRADO: 'Pago vencido',
  REEMBOLSADO_PARCIAL: 'Reembolso parcial',
  REEMBOLSADO: 'Reembolsado',
};

const COLOR: Record<EstadoPago, string> = {
  NO_APLICA: GRIS,
  PENDIENTE_PAGO: AMBAR,
  PAGADO: VERDE,
  RECHAZADO_PAGO: ROJO,
  EXPIRADO: ROJO,
  REEMBOLSADO_PARCIAL: AMBAR,
  REEMBOLSADO: GRIS,
};

/** Estado de pago de un pedido (spec 008). Para pedidos sin pago en línea no se muestra nada. */
export function InsigniaEstadoPago({ estado }: { estado: EstadoPago | undefined }) {
  if (!estado || estado === 'NO_APLICA') return null;
  return (
    <span className={`${BASE} ${COLOR[estado]}`} data-estado-pago={estado}>
      {ROTULO_ESTADO_PAGO[estado]}
    </span>
  );
}
