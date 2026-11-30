import type { ItemPedido, Pedido, Subpedido } from '@mercado/shared';
import { derivarEstadoPedido } from '../domain/estado-pedido.js';
import type { ItemDePedido, PedidoDetalle, SubpedidoDetalle } from '../domain/tipos.js';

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

/** `incluirCliente`: la bandeja del comerciante y el listado del admin ven el nombre del cliente. */
export const aSubpedidoDto = (s: SubpedidoDetalle, incluirCliente = false): Subpedido => ({
  id: s.id,
  orderId: s.pedidoId,
  stall: { stallId: s.puestoId, code: s.puestoCodigo, name: s.puestoNombre },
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
  createdAt: s.creadoEn.toISOString(),
});

/** `incluirPin`: solo el cliente dueño ve el PIN de entrega (spec 009, FR-009). */
export const aPedidoDto = (
  p: PedidoDetalle,
  incluirCliente = false,
  incluirPin = false,
): Pedido => ({
  id: p.id,
  status: derivarEstadoPedido(p.subpedidos.map((s) => s.estado)),
  totalCents: p.totalCentimos,
  shippingCents: p.envioCentimos,
  paymentStatus: p.estadoPago,
  paymentExpiresAt: p.expiraPagoEn ? p.expiraPagoEn.toISOString() : null,
  deliveryMethod: p.metodoEntrega,
  ...(incluirCliente || incluirPin ? { deliveryAddress: p.direccionEntrega } : {}),
  ...(incluirCliente ? { customerName: p.nombreCliente } : {}),
  ...(incluirPin ? { deliveryPin: p.pinEntrega } : {}),
  subOrders: p.subpedidos.map((s) => aSubpedidoDto(s)),
  createdAt: p.creadoEn.toISOString(),
});
