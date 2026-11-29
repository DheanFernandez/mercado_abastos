// Enums de la spec 008 (pago con Mercado Pago). Ver specs/008-pago-mercadopago/data-model.md.

export const EstadoReembolso = {
  SOLICITADO: 'SOLICITADO',
  COMPLETADO: 'COMPLETADO',
  FALLIDO: 'FALLIDO',
} as const;
export type EstadoReembolso = (typeof EstadoReembolso)[keyof typeof EstadoReembolso];
export const ESTADOS_REEMBOLSO = Object.values(EstadoReembolso) as [
  EstadoReembolso,
  ...EstadoReembolso[],
];

export const TipoReembolso = {
  SUBPEDIDO: 'SUBPEDIDO',
  ENVIO: 'ENVIO',
  TOTAL: 'TOTAL',
  DUPLICADO: 'DUPLICADO',
} as const;
export type TipoReembolso = (typeof TipoReembolso)[keyof typeof TipoReembolso];
export const TIPOS_REEMBOLSO = Object.values(TipoReembolso) as [TipoReembolso, ...TipoReembolso[]];

/** Estados de un pago de Mercado Pago que la API reconoce; cualquier otro se guarda como `desconocido`. */
export const EstadoPagoProveedor = {
  approved: 'approved',
  rejected: 'rejected',
  pending: 'pending',
  in_process: 'in_process',
  authorized: 'authorized',
  cancelled: 'cancelled',
  refunded: 'refunded',
  charged_back: 'charged_back',
  in_mediation: 'in_mediation',
  desconocido: 'desconocido',
} as const;
export type EstadoPagoProveedor = (typeof EstadoPagoProveedor)[keyof typeof EstadoPagoProveedor];
export const ESTADOS_PAGO_PROVEEDOR = Object.values(EstadoPagoProveedor) as [
  EstadoPagoProveedor,
  ...EstadoPagoProveedor[],
];

/** Resultado que `registrar_pago` devuelve y se guarda en `payments.outcome`. */
export const ResultadoPago = {
  APLICADO: 'APLICADO',
  REGISTRADO: 'REGISTRADO',
  DUPLICADO: 'DUPLICADO',
  TARDIO: 'TARDIO',
  INCIDENCIA: 'INCIDENCIA',
} as const;
export type ResultadoPago = (typeof ResultadoPago)[keyof typeof ResultadoPago];
export const RESULTADOS_PAGO = Object.values(ResultadoPago) as [ResultadoPago, ...ResultadoPago[]];

/** Tiempo máximo hacia Mercado Pago (spec 008, decisión 13). */
export const PAGO_TIMEOUT_MS = 10_000;
/** Reembolso `SOLICITADO` sin cerrar tras este tiempo se considera atascado y el admin puede reintentarlo. */
export const REEMBOLSO_ATASCADO_MS = 2 * 60_000;
