import type { EstadoPagoProveedor } from '@mercado/shared';
import { ESTADOS_PAGO_PAGABLES, type EstadoPago } from '@mercado/shared';

// Máquina del estado de pago del pedido y matriz de decisión de `registrar_pago` (spec 008, data-model.md y
// research R5). Es la copia en el dominio de lo que hacen las funciones SQL; una prueba de integración compara
// ambas (FR-005). Sin NestJS, BD ni Redis.

const TRANSICIONES: Record<EstadoPago, readonly EstadoPago[]> = {
  NO_APLICA: [],
  PENDIENTE_PAGO: ['PAGADO', 'RECHAZADO_PAGO', 'EXPIRADO'],
  RECHAZADO_PAGO: ['PENDIENTE_PAGO', 'PAGADO', 'EXPIRADO'],
  PAGADO: ['REEMBOLSADO_PARCIAL', 'REEMBOLSADO'],
  REEMBOLSADO_PARCIAL: ['REEMBOLSADO'],
  EXPIRADO: ['REEMBOLSADO'],
  REEMBOLSADO: [],
};

export function transicionDePagoValida(desde: EstadoPago, hasta: EstadoPago): boolean {
  return TRANSICIONES[desde].includes(hasta);
}

export function esPagable(estado: EstadoPago): boolean {
  return ESTADOS_PAGO_PAGABLES.includes(estado);
}

/** Estados en los que el pedido ya recibió un pago aprobado que se aplicó. */
export function estaPagado(estado: EstadoPago): boolean {
  return estado === 'PAGADO' || estado === 'REEMBOLSADO_PARCIAL' || estado === 'REEMBOLSADO';
}

export interface PagoParaDecidir {
  status: EstadoPagoProveedor;
  montoCents: number;
  moneda: string;
  /** `date_approved` del proveedor en milisegundos, o `null`. */
  aprobadoEnMs: number | null;
}

export interface EntradaDecision {
  estado: EstadoPago;
  totalCents: number;
  /** `payment_expires_at` en milisegundos; `null` si el pago no aplica. */
  venceEnMs: number | null;
  ahoraMs: number;
  pago: PagoParaDecidir;
}

export type MotivoIncidencia = 'MONTO' | 'MONEDA' | 'SIN_COBRO';
export type CausaReembolso = 'DUPLICADO' | 'EXPIRADO' | 'VENCIDO_AL_APROBAR';

export type Decision =
  | { tipo: 'NADA' }
  /** Se guarda el pago y se audita, sin cambiar el estado del pedido. */
  | { tipo: 'REGISTRAR' }
  | { tipo: 'APLICAR'; nuevoEstado: 'PAGADO' }
  | { tipo: 'RECHAZAR'; nuevoEstado: 'RECHAZADO_PAGO' }
  | { tipo: 'REABRIR'; nuevoEstado: 'PENDIENTE_PAGO' }
  /** El pedido venció: se expira (stock devuelto) y, si el pago estaba aprobado, se reembolsa por completo. */
  | { tipo: 'EXPIRAR' }
  | { tipo: 'INCIDENCIA'; motivo: MotivoIncidencia }
  | { tipo: 'REEMBOLSAR'; causa: CausaReembolso; expirarAntes: boolean };

const ABIERTOS = new Set<EstadoPagoProveedor>(['pending', 'in_process', 'authorized']);
const FALLIDOS = new Set<EstadoPagoProveedor>(['rejected', 'cancelled']);

/**
 * Decide qué hacer con un pago que el proveedor acaba de informar (y que ya se validó que pertenece a un pedido
 * existente). La referencia incorrecta se resuelve antes: el pedido no existe y no hay estado que decidir.
 */
export function decidirPago(e: EntradaDecision): Decision {
  const { estado, pago } = e;
  const aprobado = pago.status === 'approved';

  if (estado === 'NO_APLICA') {
    return aprobado ? { tipo: 'INCIDENCIA', motivo: 'SIN_COBRO' } : { tipo: 'NADA' };
  }

  if (aprobado) {
    if (pago.moneda !== 'PEN') return { tipo: 'INCIDENCIA', motivo: 'MONEDA' };
    if (pago.montoCents !== e.totalCents) return { tipo: 'INCIDENCIA', motivo: 'MONTO' };
    if (estaPagado(estado)) return { tipo: 'REEMBOLSAR', causa: 'DUPLICADO', expirarAntes: false };
    if (estado === 'EXPIRADO') {
      return { tipo: 'REEMBOLSAR', causa: 'EXPIRADO', expirarAntes: false };
    }
    // PENDIENTE_PAGO o RECHAZADO_PAGO
    const vencido = e.venceEnMs !== null && e.ahoraMs > e.venceEnMs;
    if (!vencido) return { tipo: 'APLICAR', nuevoEstado: 'PAGADO' };
    // Vencido por reloj pero aún no barrido: vale si se aprobó dentro del plazo (research R5).
    if (pago.aprobadoEnMs !== null && e.venceEnMs !== null && pago.aprobadoEnMs <= e.venceEnMs) {
      return { tipo: 'APLICAR', nuevoEstado: 'PAGADO' };
    }
    return { tipo: 'REEMBOLSAR', causa: 'VENCIDO_AL_APROBAR', expirarAntes: true };
  }

  // Pagos no aprobados.
  if (!esPagable(estado)) return { tipo: 'NADA' };
  const vencido = e.venceEnMs !== null && e.ahoraMs > e.venceEnMs;
  if (vencido) return { tipo: 'EXPIRAR' };
  if (FALLIDOS.has(pago.status)) {
    return estado === 'PENDIENTE_PAGO'
      ? { tipo: 'RECHAZAR', nuevoEstado: 'RECHAZADO_PAGO' }
      : { tipo: 'NADA' };
  }
  if (ABIERTOS.has(pago.status)) {
    return estado === 'RECHAZADO_PAGO'
      ? { tipo: 'REABRIR', nuevoEstado: 'PENDIENTE_PAGO' }
      : { tipo: 'REGISTRAR' };
  }
  return { tipo: 'NADA' };
}

/** Estado de pago del pedido al completarse un reembolso (research R6). */
export function estadoTrasReembolso(
  estadoActual: EstadoPago,
  reembolsadoCents: number,
  pagadoCents: number,
): EstadoPago {
  if (estadoActual === 'EXPIRADO') return 'REEMBOLSADO';
  if (reembolsadoCents >= pagadoCents) return 'REEMBOLSADO';
  return 'REEMBOLSADO_PARCIAL';
}
