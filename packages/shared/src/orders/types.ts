import type { ModoVenta } from '../catalog/enums.js';
import type { EstadoPago, EstadoPedido, EstadoSubpedido, MetodoEntrega } from './enums.js';

// Tipos de respuesta de specs/005-marketplace-pedidos/contracts/openapi.yaml. Fechas en texto ISO 8601.

export interface TiendaResumen {
  stallId: string;
  code: string;
  name: string;
}

export interface ItemPedido {
  productId: string;
  name: string;
  saleMode: ModoVenta;
  unitPriceCents: number;
  /** Decimal con 3 decimales, p. ej. "1.250". */
  quantity: string;
  subtotalCents: number;
}

export interface Subpedido {
  id: string;
  orderId: string;
  stall: TiendaResumen;
  status: EstadoSubpedido;
  subtotalCents: number;
  /** Motivo del rechazo. */
  reason: string | null;
  /** Solo en la vista del comerciante y del admin. */
  customerName?: string;
  /** Solo en la vista del comerciante y del admin: estado de pago del pedido ("Reembolsado", spec 008). */
  orderPaymentStatus?: EstadoPago;
  /** Solo en la vista del comerciante (spec 009): monto que el repartidor pagó al puesto al recoger; `null` si aún no. */
  settledCents?: number | null;
  items: ItemPedido[];
  createdAt: string;
}

export interface Pedido {
  id: string;
  status: EstadoPedido;
  /** Σ subtotales + `shippingCents`. */
  totalCents: number;
  /** Envío fijo guardado en el pedido (spec 008); 0 en pedidos anteriores. */
  shippingCents: number;
  paymentStatus: EstadoPago;
  /** Hora límite de pago; `null` si el pago no aplica. */
  paymentExpiresAt: string | null;
  deliveryMethod: MetodoEntrega;
  /** Solo en la vista del admin. */
  customerName?: string;
  /** Dirección y referencia de entrega (spec 009); `null` en pedidos anteriores. Solo cliente dueño y admin. */
  deliveryAddress?: string | null;
  /** Solo en la vista del cliente dueño (spec 009): PIN de 4 dígitos para recibir; `null` si el pedido no está pagado. */
  deliveryPin?: string | null;
  subOrders: Subpedido[];
  createdAt: string;
}

export interface PaginaPedidos {
  items: Pedido[];
  nextCursor: string | null;
}

export interface PaginaSubpedidos {
  items: Subpedido[];
  nextCursor: string | null;
}

/** Detalle de `details.productos` en un 409 `STOCK_INSUFICIENTE`. */
export interface ProductoSinStock {
  productId: string;
  nombre: string;
  /** Decimal con 3 decimales. */
  solicitado: string;
  disponible: string;
}
