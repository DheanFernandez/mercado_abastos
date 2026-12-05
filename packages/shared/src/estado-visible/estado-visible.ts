import type { EstadoPago, EstadoPedido, EstadoSubpedido } from '../orders/enums.js';

// Una sola función que convierte (estado del pedido o subpedido + estado de pago) en la ÚNICA etiqueta visible de la
// interfaz (FR-006, SC-004). La usan cliente, vendedor, repartidor y admin. Matriz y precedencias: data-model.md.

export type TonoEstado = 'aviso' | 'exito' | 'peligro' | 'neutro' | 'info';

export interface EstadoVisible {
  label: string;
  tone: TonoEstado;
  /** `true` si el pedido ya no cambia (va a "Anteriores"). */
  terminal: boolean;
}

export type EntradaEstadoVisible =
  | { tipo: 'subpedido'; estado: EstadoSubpedido; pago: EstadoPago }
  | {
      tipo: 'pedido';
      estado: EstadoPedido;
      pago: EstadoPago;
      /** Estados de sus subpedidos; permite saber si alguno ya fue recogido ("En camino"). */
      subpedidos?: readonly EstadoSubpedido[];
    };

const NO_PAGADO: readonly EstadoPago[] = ['PENDIENTE_PAGO', 'RECHAZADO_PAGO', 'EXPIRADO'];

const estado = (label: string, tone: TonoEstado, terminal: boolean): EstadoVisible => ({
  label,
  tone,
  terminal,
});

const NO_DISPONIBLE = estado('Estado no disponible', 'neutro', false);

function etiquetaBase(entrada: EntradaEstadoVisible): EstadoVisible {
  const { pago } = entrada;
  const e: string = entrada.estado;

  // Un pedido sin pagar solo puede estar PENDIENTE o CANCELADO (vencido/cancelado): lo demás es imposible.
  if (NO_PAGADO.includes(pago) && e !== 'PENDIENTE' && e !== 'CANCELADO') return NO_DISPONIBLE;

  if (pago === 'REEMBOLSADO') return estado('Reembolsado', 'neutro', true);
  if (pago === 'EXPIRADO') return estado('Venció sin pagar', 'neutro', true);
  if (pago === 'RECHAZADO_PAGO') return estado('Pago rechazado', 'peligro', false);
  if (pago === 'PENDIENTE_PAGO') return estado('Falta pagar', 'aviso', false);

  if (e === 'CANCELADO') return estado('Cancelado', 'peligro', true);
  if (e === 'RECHAZADO') return estado('Rechazado por el puesto', 'peligro', true);
  if (e === 'ENTREGADO') return estado('Entregado', 'exito', true);

  const enCamino =
    entrada.tipo === 'subpedido'
      ? e === 'RECOGIDO'
      : (entrada.subpedidos ?? []).some((s) => s === 'RECOGIDO');
  if (enCamino) return estado('En camino', 'info', false);

  if (e === 'LISTO') return estado('Listo para recoger', 'info', false);
  if (e === 'ACEPTADO' || e === 'EN_PROCESO')
    return estado('Pagado · en preparación', 'info', false);
  if (e === 'PENDIENTE') {
    return pago === 'NO_APLICA'
      ? estado('En preparación', 'info', false)
      : estado('Pagado · en preparación', 'info', false);
  }
  return NO_DISPONIBLE;
}

/** Etiqueta, tono y si es terminal. Nunca lanza: una combinación imposible da "Estado no disponible". */
export function estadoVisible(entrada: EntradaEstadoVisible): EstadoVisible {
  const base = etiquetaBase(entrada);
  if (entrada.pago === 'REEMBOLSADO_PARCIAL' && !base.terminal && base !== NO_DISPONIBLE) {
    return { ...base, label: `${base.label} · reembolso parcial` };
  }
  return base;
}
