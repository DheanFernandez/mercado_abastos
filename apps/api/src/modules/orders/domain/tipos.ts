import type { EstadoPago, EstadoSubpedido, ModoVenta } from '@mercado/shared';

// Tipos de dominio de orders (specs 005+006). Sin dependencias de framework.

export interface ItemDePedido {
  productoId: string;
  nombre: string;
  modoVenta: ModoVenta;
  precioUnitarioCentimos: number;
  /** Decimal con 3 decimales, p. ej. "1.250". */
  cantidad: string;
  subtotalCentimos: number;
}

export interface SubpedidoDetalle {
  id: string;
  pedidoId: string;
  puestoId: string;
  puestoCodigo: string;
  puestoNombre: string;
  estado: EstadoSubpedido;
  subtotalCentimos: number;
  motivo: string | null;
  nombreCliente: string;
  /** Estado de pago del pedido al que pertenece (la bandeja del comerciante muestra "Reembolsado"). */
  estadoPagoPedido: EstadoPago;
  /** Monto que el repartidor pagó al puesto al recoger (spec 009); `null` si aún no hay liquidación. */
  montoLiquidadoCentimos: number | null;
  items: ItemDePedido[];
  creadoEn: Date;
  /** `created_at::text` con toda su precisión: clave del cursor de paginación. */
  marca: string;
}

export interface PedidoDetalle {
  id: string;
  clienteId: string;
  nombreCliente: string;
  /** Σ subtotales + envío. */
  totalCentimos: number;
  /** Envío fijo guardado en el pedido (spec 008); 0 en pedidos anteriores. */
  envioCentimos: number;
  estadoPago: EstadoPago;
  /** Hora límite de pago; `null` si el pago no aplica. */
  expiraPagoEn: Date | null;
  metodoEntrega: 'RECOJO';
  /** Dirección y referencia de entrega (spec 009); `null` en pedidos anteriores. */
  direccionEntrega: string | null;
  /** PIN de entrega (spec 009): solo se expone al cliente dueño, mientras el pedido está pagado y sin entregar. */
  pinEntrega: string | null;
  creadoEn: Date;
  marca: string;
  subpedidos: SubpedidoDetalle[];
}

export interface Pagina<T> {
  items: T[];
  /** Cursor opaco de la página siguiente o `null` si no hay más. */
  siguiente: string | null;
}
