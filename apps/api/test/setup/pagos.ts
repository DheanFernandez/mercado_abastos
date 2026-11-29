import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  calcularFirma,
  construirManifiesto,
} from '../../src/modules/payments/domain/firma-webhook.js';
import { PASARELA_PAGOS } from '../../src/modules/payments/application/ports/pasarela-pagos.js';
import { PasarelaMemoria } from '../../src/modules/payments/infrastructure/pasarela-memoria.js';
import { sesionDe, type SesionDePrueba } from './fixtures.js';
import { API } from './mercado.js';
import { escenarioPedidos, pedir, type EscenarioPedidos, type PedidoRespuesta } from './pedidos.js';
import { crearAppPrueba, type AppPrueba, type OpcionesAppPrueba } from './test-app.js';

// Ayudas de las pruebas de pago (spec 008): la API completa con el pago habilitado y la pasarela simulada
// (`PasarelaMemoria`), el webhook firmado y el pedido pagado "en el proveedor".

export const SECRETO_WEBHOOK = 'whsec-de-pruebas-0123456789abcdef';

export const MP_ENV = {
  MP_MODO: 'sandbox',
  MP_ACCESS_TOKEN: 'TEST-0000000000000000-token-de-pruebas',
  MP_WEBHOOK_SECRET: SECRETO_WEBHOOK,
  MP_NOTIFICATION_URL: 'https://api.ejemplo.pe/api/v1/payments/webhook',
  FRONT_URL_PAGO_RESULTADO: 'http://localhost:3000/pedidos',
  PAGO_EXPIRACION_MIN: '30',
  ENVIO_TARIFA_FIJA: '5.00',
  PLATAFORMA_COMISION_PCT: '0',
} satisfies Record<string, string>;

export interface AppConPago {
  t: AppPrueba;
  pasarela: PasarelaMemoria;
}

/** La API con `MP_MODO=sandbox` y la pasarela en memoria inyectada. */
export async function crearAppConPago(
  opciones: Omit<OpcionesAppPrueba, 'env'> & { env?: Record<string, string> } = {},
): Promise<AppConPago> {
  const pasarela = new PasarelaMemoria();
  const previo = opciones.ajustar;
  const t = await crearAppPrueba({
    ...opciones,
    env: { ...MP_ENV, ...opciones.env },
    ajustar: (builder) => {
      const b = builder.overrideProvider(PASARELA_PAGOS).useValue(pasarela);
      return previo ? previo(b) : b;
    },
  });
  return { t, pasarela };
}

let contador = 1_000_000;
/** Identificador de pago de Mercado Pago único y numérico (como los reales). */
export const nuevoMpId = (): string => String(++contador);

export interface PagoSimulado {
  id?: string;
  status?: 'approved' | 'rejected' | 'pending' | 'in_process' | 'authorized' | 'cancelled';
  montoCents?: number;
  moneda?: string;
  aprobadoEn?: Date | null;
}

/** Programa en el "proveedor" un pago del pedido (por defecto aprobado, por el total exacto). */
export function programarPago(
  pasarela: PasarelaMemoria,
  pedido: Pick<PedidoRespuesta, 'id' | 'totalCents'>,
  pago: PagoSimulado = {},
) {
  return pasarela.registrarPago({
    id: pago.id ?? nuevoMpId(),
    referenciaExterna: pedido.id,
    status: pago.status ?? 'approved',
    montoCents: pago.montoCents ?? pedido.totalCents,
    moneda: pago.moneda ?? 'PEN',
    ...(pago.aprobadoEn !== undefined ? { aprobadoEn: pago.aprobadoEn } : {}),
  });
}

export interface WebhookFirmado {
  query: Record<string, string>;
  headers: Record<string, string>;
}

/** Cabeceras y query de una notificación de Mercado Pago bien firmada (con opciones para alterarla). */
export function firmarWebhook(
  dataId: string,
  opciones: {
    requestId?: string;
    ts?: number;
    secreto?: string;
    tipo?: string;
    manifiestoDataId?: string;
  } = {},
): WebhookFirmado {
  const requestId = opciones.requestId ?? `req-${randomUUID()}`;
  const ts = opciones.ts ?? Date.now();
  const manifiesto = construirManifiesto(
    opciones.manifiestoDataId ?? dataId,
    requestId,
    String(ts),
  );
  const v1 = calcularFirma(opciones.secreto ?? SECRETO_WEBHOOK, manifiesto);
  return {
    query: { 'data.id': dataId, type: opciones.tipo ?? 'payment' },
    headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId },
  };
}

export function enviarWebhook(t: AppPrueba, w: WebhookFirmado, cuerpo: object = {}) {
  return request(t.http).post(`${API}/payments/webhook`).query(w.query).set(w.headers).send(cuerpo);
}

export interface EscenarioPago extends EscenarioPedidos {
  pedido: PedidoRespuesta;
}

/** Escenario de la 005 más un pedido de 2 puestos (plátano 1 kg = 3,50 y 2 paltas = 4,00) y el envío fijo. */
export async function escenarioConPedido(t: AppPrueba): Promise<EscenarioPago> {
  const e = await escenarioPedidos(t);
  const res = await pedir(t, e.cliente, [
    { productId: e.platano.id, quantity: '1.000' },
    { productId: e.palta.id, quantity: '2' },
  ]);
  if (res.status !== 201)
    throw new Error(`No se creó el pedido: ${res.status} ${JSON.stringify(res.body)}`);
  return { ...e, pedido: res.body as PedidoRespuesta };
}

export function pagarPedidoApi(t: AppPrueba, cliente: SesionDePrueba, pedidoId: string) {
  return request(t.http).post(`${API}/orders/${pedidoId}/pagar`).set(cliente.auth);
}

export function verificarPagoApi(t: AppPrueba, cliente: SesionDePrueba, pedidoId: string) {
  return request(t.http).post(`${API}/orders/${pedidoId}/verificar-pago`).set(cliente.auth);
}

export async function estadoPagoEnBd(t: AppPrueba, pedidoId: string): Promise<string> {
  const [f] = await t.sql<
    { s: string }[]
  >`select payment_status as s from orders where id = ${pedidoId}`;
  return f!.s;
}

/** Atajo: un cliente nuevo y su sesión (para probar pedidos ajenos). */
export const otroCliente = (t: AppPrueba) => sesionDe(t, 'CLIENTE');
