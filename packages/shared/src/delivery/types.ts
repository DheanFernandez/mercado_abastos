import type { ModoVenta } from '../catalog/enums.js';
import type { EstadoPedido, EstadoSubpedido } from '../orders/enums.js';

// Tipos de respuesta de la spec 009. Fechas en texto ISO 8601, dinero en céntimos. Nada de estos tipos contiene
// datos de pago: el repartidor nunca los recibe (FR-014).

export interface ParadaDisponible {
  stallCode: string;
  stallName: string;
  sector: string;
  itemCount: number;
}

/** Un pedido pagado que nadie ha tomado. Sin datos del cliente ni de pago. */
export interface PedidoDisponible {
  orderId: string;
  /** Código legible del pedido AYM-XXXXXX (spec 011). */
  code: string;
  /** Lo que ganará el repartidor al entregarlo. */
  shippingCents: number;
  paidAt: string;
  stops: ParadaDisponible[];
}

export interface ItemEntrega {
  name: string;
  saleMode: ModoVenta;
  quantity: string;
}

export interface ParadaEntrega {
  subOrderId: string;
  stallCode: string;
  stallName: string;
  sector: string;
  status: EstadoSubpedido;
  /** Monto a pagar al puesto (monto_liquidacion). */
  amountToPayCents: number;
  /** Ya se registró la liquidación (RECOGIDO). */
  settled: boolean;
  /** `true` cuando el comerciante lo marcó LISTO y aún no se recoge. */
  canPickup: boolean;
  items: ItemEntrega[];
}

export interface EntregaRepartidor {
  orderId: string;
  /** Código legible del pedido AYM-XXXXXX (spec 011). */
  code: string;
  status: EstadoPedido;
  /** Ganancia del repartidor por este pedido. */
  shippingCents: number;
  assignedAt: string;
  deliveredAt: string | null;
  /** Pedido por entregar (con algún subpedido vivo sin ENTREGADO). */
  active: boolean;
  /** Solo en pedidos activos. */
  customer: { name: string; phone: string; address: string | null } | null;
  blocked: boolean;
  attemptsLeft: number;
  /** Todos los subpedidos vivos están RECOGIDO. */
  canDeliver: boolean;
  stops: ParadaEntrega[];
}

export interface MisEntregas {
  items: EntregaRepartidor[];
  /** Suma del envío de los pedidos entregados. */
  earningsCents: number;
  deliveredCount: number;
  activeCount: number;
  maxActive: number;
}

export interface PaginaDisponibles {
  items: PedidoDisponible[];
}

export interface ResumenPuesto {
  stallCode: string;
  stallName: string;
  settledCents: number;
  subOrders: number;
}

export interface ResumenRepartidor {
  courierId: string;
  courierName: string;
  deliveredOrders: number;
  earningsCents: number;
}

export interface PedidoOperativo {
  orderId: string;
  /** Código legible del pedido AYM-XXXXXX (spec 011). */
  code: string;
  paidAt: string;
  courierName: string | null;
  shippingCents: number;
  /** Horas desde el pago. */
  hours: number;
  /** Se puede liberar la asignación (asignado y nada recogido). */
  canRelease: boolean;
  blocked: boolean;
}

export interface ResumenAdmin {
  from: string;
  to: string;
  collectedCents: number;
  refundedCents: number;
  settledCents: number;
  byStall: ResumenPuesto[];
  byCourier: ResumenRepartidor[];
  unassigned: PedidoOperativo[];
  stuck: PedidoOperativo[];
  blocked: PedidoOperativo[];
}
