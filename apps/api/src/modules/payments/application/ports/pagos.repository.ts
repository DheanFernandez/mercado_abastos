import type { EstadoPago, EstadoReembolso, TipoReembolso } from '@mercado/shared';
import type { ContextoPeticion } from '../../../../common/contexto.js';

export type ResultadoPreparar =
  | { resultado: 'EXPIRADO' | 'NO_PAGABLE'; estadoPago: EstadoPago }
  | {
      resultado: 'OK';
      estadoPago: EstadoPago;
      pedidoId: string;
      totalCents: number;
      shippingCents: number;
      expiraEn: Date;
      preferencia: { id: string; initPoint: string; sandboxInitPoint: string } | null;
      subpedidos: { id: string; codigo: string; subtotalCents: number; productos: number }[];
    };

export interface PreferenciaGuardada {
  id: string;
  initPoint: string;
  sandboxInitPoint: string;
  reutilizada: boolean;
}

export interface PagoDelPedido {
  pedidoId: string;
  estadoPago: EstadoPago;
  totalCents: number;
  shippingCents: number;
  expiraEn: Date | null;
  reembolsos: {
    id: string;
    tipo: TipoReembolso;
    subpedidoId: string | null;
    montoCents: number;
    estado: EstadoReembolso;
    creadoEn: Date;
  }[];
}

export interface DatosRegistrarPago {
  pedidoId: string;
  mpPaymentId: string;
  status: string;
  statusDetail: string | null;
  montoCents: number;
  moneda: string;
  aprobadoEn: Date | null;
}

export interface ResultadoRegistrarPago {
  resultado: 'APLICADO' | 'REGISTRADO' | 'DUPLICADO' | 'TARDIO' | 'INCIDENCIA' | 'SIN_CAMBIO';
  estadoPago: EstadoPago | null;
  cambio: boolean;
  reembolsoId: string | null;
}

export interface ReembolsoParaEjecutar {
  id: string;
  mpPaymentId: string;
  montoCents: number;
  claveIdempotencia: string;
  estado: EstadoReembolso;
}

export interface ReembolsoAdminFila {
  id: string;
  pedidoId: string;
  tipo: TipoReembolso;
  subpedidoId: string | null;
  montoCents: number;
  estado: EstadoReembolso;
  intentos: number;
  codigoError: string | null;
  creadoEn: Date;
  /** Última vez que cambió: un SOLICITADO sin cerrar desde hace más de 2 min está atascado. */
  actualizadoEn: Date;
}

/** Todas las transiciones de pago son funciones SQL con `FOR UPDATE` (research R3); aquí solo se llaman. */
export interface PagosRepository {
  prepararPago(
    pedidoId: string,
    clienteId: string,
    ctx: ContextoPeticion,
  ): Promise<ResultadoPreparar>;
  registrarPreferencia(
    pedidoId: string,
    preferencia: { id: string; initPoint: string; sandboxInitPoint: string },
    ctx: ContextoPeticion,
  ): Promise<PreferenciaGuardada>;
  /** `expirar: false` solo comprueba la propiedad y lee el estado, sin aplicar la expiración perezosa. */
  obtenerPagoPedido(pedidoId: string, clienteId: string, expirar?: boolean): Promise<PagoDelPedido>;
  cancelarNoPagado(
    pedidoId: string,
    clienteId: string,
    ctx: ContextoPeticion,
  ): Promise<{ resultado: 'OK' | 'NO_PAGABLE'; estadoPago: EstadoPago }>;

  registrarEventoWebhook(
    requestId: string,
    mpPaymentId: string | null,
    tema: string,
  ): Promise<{ nuevo: boolean; procesado: boolean }>;
  marcarEventoProcesado(requestId: string, resultado: string): Promise<void>;
  registrarPago(datos: DatosRegistrarPago, ctx: ContextoPeticion): Promise<ResultadoRegistrarPago>;

  obtenerReembolso(id: string): Promise<ReembolsoParaEjecutar | null>;
  completarReembolso(id: string, mpRefundId: string, ctx: ContextoPeticion): Promise<EstadoPago>;
  fallarReembolso(id: string, codigoError: string, ctx: ContextoPeticion): Promise<void>;
  reintentarReembolso(id: string, adminId: string, ctx: ContextoPeticion): Promise<void>;
  listarReembolsos(estados: EstadoReembolso[]): Promise<ReembolsoAdminFila[]>;
  buscarReembolsoAdmin(id: string): Promise<ReembolsoAdminFila | null>;
  /** Totales del rango [desde, hasta) para el resumen del admin (spec 009): pagos aplicados y reembolsos completados. */
  totalesDelPeriodo(
    desde: Date,
    hasta: Date,
  ): Promise<{ cobradoCents: number; reembolsadoCents: number }>;
}

export const PAGOS_REPOSITORY = Symbol('PAGOS_REPOSITORY');
