import {
  MAX_INTENTOS_PIN,
  type EntregaRepartidor,
  type MisEntregas,
  type PedidoDisponible,
  type PedidoOperativo,
  type ResumenAdmin,
} from '@mercado/shared';
import type {
  ResumenAdminResultado,
  MisEntregasResultado,
} from '../application/entregas/entregas.use-cases.js';
import { derivarEstadoPedido } from '../domain/estado-pedido.js';
import { esPedidoActivo, puedeEntregar, puedeRecoger } from '../domain/entrega.js';
import type {
  DisponibleDetalle,
  EntregaDetalle,
  PedidoOperativoDetalle,
} from '../domain/tipos-entrega.js';

// Dominio → DTO de la spec 009. Ninguno incluye datos de pago, el PIN ni el total que pagó el cliente (FR-014).

export const aDisponibleDto = (d: DisponibleDetalle): PedidoDisponible => ({
  orderId: d.pedidoId,
  code: d.codigo,
  shippingCents: d.envioCentimos,
  paidAt: d.pagadoEn.toISOString(),
  stops: d.paradas.map((p) => ({
    stallCode: p.puestoCodigo,
    stallName: p.puestoNombre,
    sector: p.sector,
    itemCount: p.cantidadItems,
  })),
});

/** Nombre y teléfono del cliente solo mientras el pedido sigue activo (FR-014). */
export function aEntregaDto(
  e: EntregaDetalle,
  maximoIntentos: number = MAX_INTENTOS_PIN,
): EntregaRepartidor {
  const estados = e.paradas.map((p) => p.estado);
  const activo = esPedidoActivo(estados);
  return {
    orderId: e.pedidoId,
    code: e.codigo,
    status: derivarEstadoPedido(estados),
    shippingCents: e.envioCentimos,
    assignedAt: e.asignadoEn.toISOString(),
    deliveredAt: e.entregadoEn ? e.entregadoEn.toISOString() : null,
    active: activo,
    customer: activo
      ? { name: e.clienteNombre, phone: e.clienteTelefono, address: e.clienteDireccion }
      : null,
    blocked: e.bloqueado,
    attemptsLeft: Math.max(0, maximoIntentos - e.intentosPin),
    canDeliver: !e.bloqueado && e.entregadoEn === null && puedeEntregar(estados),
    stops: e.paradas.map((p) => ({
      subOrderId: p.subpedidoId,
      stallCode: p.puestoCodigo,
      stallName: p.puestoNombre,
      sector: p.sector,
      status: p.estado,
      amountToPayCents: p.montoLiquidacionCentimos,
      settled: p.liquidado,
      canPickup: puedeRecoger(p.estado),
      items: p.items.map((i) => ({ name: i.nombre, saleMode: i.modoVenta, quantity: i.cantidad })),
    })),
  };
}

export const aMisEntregasDto = (
  r: MisEntregasResultado,
  maximoIntentos: number = MAX_INTENTOS_PIN,
): MisEntregas => ({
  items: r.items.map((e) => aEntregaDto(e, maximoIntentos)),
  earningsCents: r.gananciaCentimos,
  deliveredCount: r.entregados,
  activeCount: r.activos,
  maxActive: r.maximoActivos,
});

const aOperativoDto = (p: PedidoOperativoDetalle): PedidoOperativo => ({
  orderId: p.pedidoId,
  code: p.codigo,
  paidAt: p.pagadoEn.toISOString(),
  courierName: p.repartidorNombre,
  shippingCents: p.envioCentimos,
  hours: p.horas,
  canRelease: p.puedeLiberar,
  blocked: p.bloqueado,
});

export const aResumenAdminDto = (r: ResumenAdminResultado): ResumenAdmin => ({
  from: r.from,
  to: r.to,
  collectedCents: r.cobradoCentimos,
  refundedCents: r.reembolsadoCentimos,
  settledCents: r.liquidadoCentimos,
  byStall: r.porPuesto.map((p) => ({
    stallCode: p.puestoCodigo,
    stallName: p.puestoNombre,
    settledCents: p.liquidadoCentimos,
    subOrders: p.subpedidos,
  })),
  byCourier: r.porRepartidor.map((c) => ({
    courierId: c.repartidorId,
    courierName: c.repartidorNombre,
    deliveredOrders: c.entregados,
    earningsCents: c.gananciaCentimos,
  })),
  unassigned: r.sinRepartidor.map(aOperativoDto),
  stuck: r.atascados.map(aOperativoDto),
  blocked: r.bloqueados.map(aOperativoDto),
});
