// Enums y límites de las specs 005+006 (data-model.md). Mismo estilo que catalog/enums.ts.

export const EstadoSubpedido = {
  PENDIENTE: 'PENDIENTE',
  ACEPTADO: 'ACEPTADO',
  LISTO: 'LISTO',
  ENTREGADO: 'ENTREGADO',
  CANCELADO: 'CANCELADO',
  RECHAZADO: 'RECHAZADO',
} as const;
export type EstadoSubpedido = (typeof EstadoSubpedido)[keyof typeof EstadoSubpedido];
export const ESTADOS_SUBPEDIDO = Object.values(EstadoSubpedido) as [
  EstadoSubpedido,
  ...EstadoSubpedido[],
];

/** Estado general del pedido: se deriva de sus subpedidos, no se guarda (research R7). */
export const EstadoPedido = {
  PENDIENTE: 'PENDIENTE',
  EN_PROCESO: 'EN_PROCESO',
  LISTO: 'LISTO',
  ENTREGADO: 'ENTREGADO',
  CANCELADO: 'CANCELADO',
} as const;
export type EstadoPedido = (typeof EstadoPedido)[keyof typeof EstadoPedido];
export const ESTADOS_PEDIDO = Object.values(EstadoPedido) as [EstadoPedido, ...EstadoPedido[]];

/** La 008+009 ampliará la lista; por ahora el pago no aplica. */
export const EstadoPago = { NO_APLICA: 'NO_APLICA' } as const;
export type EstadoPago = (typeof EstadoPago)[keyof typeof EstadoPago];

export const MetodoEntrega = { RECOJO: 'RECOJO' } as const;
export type MetodoEntrega = (typeof MetodoEntrega)[keyof typeof MetodoEntrega];

export const AccionSubpedido = {
  ACEPTAR: 'ACEPTAR',
  RECHAZAR: 'RECHAZAR',
  MARCAR_LISTO: 'MARCAR_LISTO',
  ENTREGAR: 'ENTREGAR',
  CANCELAR: 'CANCELAR',
} as const;
export type AccionSubpedido = (typeof AccionSubpedido)[keyof typeof AccionSubpedido];
export const ACCIONES_SUBPEDIDO = Object.values(AccionSubpedido) as [
  AccionSubpedido,
  ...AccionSubpedido[],
];

/** Valores de `details.regla` en un `OPERACION_NO_PERMITIDA` de pedidos. */
export const ReglaPedido = {
  PRODUCTO_NO_DISPONIBLE: 'PRODUCTO_NO_DISPONIBLE',
  CLAVE_IDEMPOTENCIA_REUTILIZADA: 'CLAVE_IDEMPOTENCIA_REUTILIZADA',
} as const;
export type ReglaPedido = (typeof ReglaPedido)[keyof typeof ReglaPedido];

/** Límites de FR-008 y FR-027 (cantidades en milésimas). */
export const MAX_LINEAS_PEDIDO = 50;
export const MAX_CANTIDAD_LINEA_MILESIMAS = 100_000;
export const KILO_MINIMO_MILESIMAS = 250;
export const KILO_PASO_MILESIMAS = 250;
export const UNIDAD_MINIMA_MILESIMAS = 1000;
export const MAX_BUSQUEDA = 80;
export const LIMITE_PAGINA_DEFECTO = 20;
export const LIMITE_PAGINA_MAXIMO = 50;
export const MAX_IDS_LOOKUP = 50;
