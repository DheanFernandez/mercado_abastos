import type { EstadoPago } from '@mercado/shared';

const BASE = 'inline-flex items-center rounded-control border px-2 py-0.5 text-xs font-semibold';
const VERDE = 'border-exito-borde bg-exito-fondo text-exito';
const ROJO = 'border-error-borde bg-error-fondo text-error';
const GRIS = 'border-borde bg-superficie text-secundario';
const AMBAR = 'border-pendiente-borde bg-pendiente-fondo text-pendiente';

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
