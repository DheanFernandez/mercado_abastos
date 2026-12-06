import type { ItemPedido, Pedido, Subpedido, TiemposSubpedido } from '@mercado/shared';
import { derivarEstadoPedido } from '../domain/estado-pedido.js';
import type {
  ItemDePedido,
  PedidoDetalle,
  SubpedidoDetalle,
  TiemposSubpedido as Tiempos,
} from '../domain/tipos.js';

// Dominio → DTO de specs/005-marketplace-pedidos/contracts/openapi.yaml. El estado del pedido se deriva
// de sus subpedidos aquí, nunca se guarda (FR-018).

const aItemDto = (i: ItemDePedido): ItemPedido => ({
  productId: i.productoId,
  name: i.nombre,
  saleMode: i.modoVenta,
  unitPriceCents: i.precioUnitarioCentimos,
  quantity: i.cantidad,
  subtotalCents: i.subtotalCentimos,
});

const iso = (fecha: Date | null): string | null => (fecha ? fecha.toISOString() : null);

const aTiemposDto = (t: Tiempos): TiemposSubpedido => ({
  acceptedAt: iso(t.aceptadoEn),
  readyAt: iso(t.listoEn),
  pickedUpAt: iso(t.recogidoEn),
  deliveredAt: iso(t.entregadoEn),
});

/** `incluirCliente`: la bandeja del comerciante y el listado del admin ven el nombre del cliente. */
export const aSubpedidoDto = (s: SubpedidoDetalle, incluirCliente = false): Subpedido => ({
  id: s.id,
  orderId: s.pedidoId,
  orderCode: s.codigoPedido,
  stall: {
    stallId: s.puestoId,
    code: s.puestoCodigo,
    name: s.puestoNombre,
    sectorName: s.puestoSector,
  },
  status: s.estado,
  subtotalCents: s.subtotalCentimos,
  reason: s.motivo,
  ...(incluirCliente
    ? {
        customerName: s.nombreCliente,
        orderPaymentStatus: s.estadoPagoPedido,
        settledCents: s.montoLiquidadoCentimos,
      }
    : {}),
  items: s.items.map(aItemDto),
  times: aTiemposDto(s.tiempos),
  createdAt: s.creadoEn.toISOString(),
});

/** `incluirPin`: solo el cliente dueño ve el PIN de entrega (spec 009, FR-009). */
export const aPedidoDto = (
  p: PedidoDetalle,
  incluirCliente = false,
  incluirPin = false,
): Pedido => ({
  id: p.id,
  code: p.codigo,
  status: derivarEstadoPedido(p.subpedidos.map((s) => s.estado)),
  totalCents: p.totalCentimos,
  shippingCents: p.envioCentimos,
  paymentStatus: p.estadoPago,
  paymentExpiresAt: p.expiraPagoEn ? p.expiraPagoEn.toISOString() : null,
  paidAt: iso(p.pagadoEn),
  sandbox: p.sandbox,
  deliveryMethod: p.metodoEntrega,
  ...(incluirCliente || incluirPin ? { deliveryAddress: p.direccionEntrega } : {}),
  ...(incluirCliente ? { customerName: p.nombreCliente } : {}),
  ...(incluirPin ? { deliveryPin: p.pinEntrega } : {}),
  subOrders: p.subpedidos.map((s) => aSubpedidoDto(s)),
  createdAt: p.creadoEn.toISOString(),
});
