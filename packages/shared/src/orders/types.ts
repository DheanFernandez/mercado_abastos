import type { ModoVenta } from '../catalog/enums.js';
import type { EstadoPago, EstadoPedido, EstadoSubpedido, MetodoEntrega } from './enums.js';

// Tipos de respuesta de specs/005-marketplace-pedidos/contracts/openapi.yaml. Fechas en texto ISO 8601.

export interface TiendaResumen {
  stallId: string;
  code: string;
  /** Nombre comercial del puesto (el de su tienda). Para mostrarlo usa `nombrePuesto()`. */
  name: string;
  /** Sector del puesto; `null` si no hay dato (pedidos anteriores sin sector copiado). */
  sectorName: string | null;
}

/** Hora de cada transición del subpedido (spec 011, B6); `null` si no ocurrió o no hay dato. */
export interface TiemposSubpedido {
  acceptedAt: string | null;
  readyAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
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
  /** Código legible del pedido (spec 011). */
  orderCode: string;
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
  /** Spec 011: hora de cada paso del subpedido. */
  times: TiemposSubpedido;
  createdAt: string;
}

export interface Pedido {
  id: string;
  /** Código legible AYM-XXXXXX (spec 011). */
  code: string;
  status: EstadoPedido;
  /** Σ subtotales + `shippingCents`. */
  totalCents: number;
  /** Envío fijo guardado en el pedido (spec 008); 0 en pedidos anteriores. */
  shippingCents: number;
  paymentStatus: EstadoPago;
  /** Hora límite de pago; `null` si el pago no aplica. */
  paymentExpiresAt: string | null;
  /** Momento en que se pagó; `null` si nunca se pagó (spec 011). */
  paidAt?: string | null;
  /** `true` si el pago usa credenciales de prueba de Mercado Pago ("Modo de prueba", spec 011); solo en el detalle. */
  sandbox?: boolean;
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

/** `POST /orders/cotizar` (spec 011): mismos importes que tendría el pedido creado con los mismos ítems. */
export interface Cotizacion {
  stalls: { stall: TiendaResumen; itemCount: number; subtotalCents: number }[];
  itemCount: number;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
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
