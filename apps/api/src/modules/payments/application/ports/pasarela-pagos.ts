import type { EstadoPagoProveedor } from '@mercado/shared';

/** Un ítem de la preferencia: un subpedido ("Puesto <código> – <n> productos") o el envío. */
export interface ItemPreferencia {
  /** Identificador interno (id del subpedido o `envio`). */
  id: string;
  titulo: string;
  /** Precio del ítem en céntimos (cantidad siempre 1). */
  precioCents: number;
}

export interface DatosPreferencia {
  /** `external_reference` del pago: el id del pedido. */
  pedidoId: string;
  items: ItemPreferencia[];
  /** `expiration_date_to` de la preferencia: la hora límite de pago del pedido. */
  expiraEn: Date;
  notificationUrl: string;
  backUrls: { success: string; failure: string; pending: string };
}

export interface PreferenciaCreada {
  id: string;
  initPoint: string;
  sandboxInitPoint: string;
}

/** Pago tal como lo informa el proveedor (la única fuente de verdad; nunca el cuerpo del webhook). */
export interface PagoProveedor {
  id: string;
  status: EstadoPagoProveedor;
  statusDetail: string | null;
  montoCents: number;
  moneda: string;
  /** `external_reference`: el id del pedido que enviamos al crear la preferencia. */
  referenciaExterna: string | null;
  aprobadoEn: Date | null;
}

export interface SolicitudReembolso {
  mpPaymentId: string;
  montoCents: number;
  /** `X-Idempotency-Key` estable del reembolso: reintentar la misma clave nunca devuelve dinero dos veces. */
  claveIdempotencia: string;
}

/**
 * Puerto de la pasarela de pagos (principio X). Todos los métodos lanzan `ErrorDominio` con el código
 * `PAGO_PROVEEDOR_NO_DISPONIBLE` si el proveedor falla o tarda más de 10 s; nunca filtran su texto ni el token.
 */
export interface PasarelaPagos {
  crearPreferencia(datos: DatosPreferencia): Promise<PreferenciaCreada>;
  obtenerPago(mpPaymentId: string): Promise<PagoProveedor>;
  buscarPagosPorReferencia(pedidoId: string): Promise<PagoProveedor[]>;
  reembolsar(solicitud: SolicitudReembolso): Promise<{ mpRefundId: string }>;
}

export const PASARELA_PAGOS = Symbol('PASARELA_PAGOS');
