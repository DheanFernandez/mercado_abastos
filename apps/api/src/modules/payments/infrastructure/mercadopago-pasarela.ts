import { MercadoPagoConfig, Payment, PaymentRefund, Preference } from 'mercadopago';
import { ESTADOS_PAGO_PROVEEDOR, PAGO_TIMEOUT_MS, type EstadoPagoProveedor } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { centimosAMonto, montoACentimos } from '../domain/monto.js';
import type {
  DatosPreferencia,
  PagoProveedor,
  PasarelaPagos,
  PreferenciaCreada,
  SolicitudReembolso,
} from '../application/ports/pasarela-pagos.js';

const MENSAJE_NO_DISPONIBLE =
  'El servicio de pagos no está disponible. Inténtalo de nuevo en unos minutos.';

/**
 * Mercado Pago rechaza `auto_return` ("back_url.success must be defined") si la URL de retorno no es pública:
 * con `http://localhost` (desarrollo) se omite y el comprador vuelve con el botón "Volver al sitio".
 */
export function admiteAutoReturn(urlExito: string): boolean {
  try {
    const url = new URL(urlExito);
    return url.protocol === 'https:' && !['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  } catch {
    return false;
  }
}

/** Cualquier fallo del proveedor se traduce a un error genérico: ni su texto ni el token salen de aquí. */
function noDisponible(): ErrorDominio {
  return new ErrorDominio('PAGO_PROVEEDOR_NO_DISPONIBLE', MENSAJE_NO_DISPONIBLE);
}

/** `Promise.race` con un tope duro de 10 s, además del tiempo máximo del SDK. */
async function conTope<T>(promesa: Promise<T>, tiempoMaximoMs: number): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const tope = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(noDisponible()), tiempoMaximoMs);
  });
  try {
    return await Promise.race([promesa, tope]);
  } catch (error) {
    throw error instanceof ErrorDominio ? error : noDisponible();
  } finally {
    clearTimeout(temporizador);
  }
}

interface RespuestaPago {
  id?: number | string;
  status?: string;
  status_detail?: string;
  transaction_amount?: number;
  currency_id?: string;
  external_reference?: string;
  date_approved?: string;
}

function aPagoProveedor(r: RespuestaPago): PagoProveedor {
  if (r.id === undefined || r.transaction_amount === undefined) throw noDisponible();
  const status = ESTADOS_PAGO_PROVEEDOR.includes(r.status as EstadoPagoProveedor)
    ? (r.status as EstadoPagoProveedor)
    : 'desconocido';
  const aprobado = r.date_approved ? new Date(r.date_approved) : null;
  return {
    id: String(r.id),
    status,
    statusDetail: r.status_detail ? r.status_detail.slice(0, 100) : null,
    montoCents: montoACentimos(r.transaction_amount),
    moneda: r.currency_id ?? 'PEN',
    referenciaExterna: r.external_reference ? r.external_reference : null,
    aprobadoEn: aprobado && !Number.isNaN(aprobado.getTime()) ? aprobado : null,
  };
}

/**
 * Adaptador de Mercado Pago (Checkout Pro clásico) con el SDK oficial. Credenciales solo aquí; el SDK usa
 * `fetch` nativo, por lo que `msw` lo intercepta en las pruebas.
 */
export class MercadoPagoPasarela implements PasarelaPagos {
  private readonly config: MercadoPagoConfig;

  /** `tiempoMaximoMs` es el tope por llamada (10 s por decisión 13); solo las pruebas lo acortan. */
  constructor(
    accessToken: string,
    private readonly tiempoMaximoMs: number = PAGO_TIMEOUT_MS,
  ) {
    // Sin reintentos automáticos del SDK: el tope total es de 10 s por llamada.
    this.config = new MercadoPagoConfig({
      accessToken,
      options: {
        timeout: tiempoMaximoMs >= 2000 ? tiempoMaximoMs - 1000 : tiempoMaximoMs,
        maxRetries: 0,
      },
    });
  }

  async crearPreferencia(datos: DatosPreferencia): Promise<PreferenciaCreada> {
    const cuerpo = {
      items: datos.items.map((item) => ({
        id: item.id,
        title: item.titulo.slice(0, 256),
        quantity: 1,
        unit_price: centimosAMonto(item.precioCents),
        currency_id: 'PEN',
      })),
      external_reference: datos.pedidoId,
      notification_url: datos.notificationUrl,
      back_urls: datos.backUrls,
      ...(admiteAutoReturn(datos.backUrls.success) ? { auto_return: 'approved' } : {}),
      expires: true,
      expiration_date_to: datos.expiraEn.toISOString(),
    };
    const respuesta = await conTope(
      new Preference(this.config).create({ body: cuerpo }),
      this.tiempoMaximoMs,
    );
    if (!respuesta.id || !respuesta.init_point || !respuesta.sandbox_init_point)
      throw noDisponible();
    return {
      id: respuesta.id,
      initPoint: respuesta.init_point,
      sandboxInitPoint: respuesta.sandbox_init_point,
    };
  }

  async obtenerPago(mpPaymentId: string): Promise<PagoProveedor> {
    const respuesta = await conTope(
      new Payment(this.config).get({ id: mpPaymentId }),
      this.tiempoMaximoMs,
    );
    return aPagoProveedor(respuesta as RespuestaPago);
  }

  async buscarPagosPorReferencia(pedidoId: string): Promise<PagoProveedor[]> {
    const respuesta = await conTope(
      new Payment(this.config).search({
        options: { external_reference: pedidoId, sort: 'date_created', criteria: 'asc', limit: 50 },
      }),
      this.tiempoMaximoMs,
    );
    return (respuesta.results ?? []).map((r) => aPagoProveedor(r as RespuestaPago));
  }

  async reembolsar(solicitud: SolicitudReembolso): Promise<{ mpRefundId: string }> {
    const respuesta = await conTope(
      new PaymentRefund(this.config).create({
        payment_id: solicitud.mpPaymentId,
        body: { amount: centimosAMonto(solicitud.montoCents) },
        requestOptions: { idempotencyKey: solicitud.claveIdempotencia },
      }),
      this.tiempoMaximoMs,
    );
    if (respuesta.id === undefined || respuesta.id === null) throw noDisponible();
    return { mpRefundId: String(respuesta.id) };
  }
}
