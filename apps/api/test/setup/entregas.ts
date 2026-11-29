import request from 'supertest';
import type { SesionDePrueba } from './fixtures.js';
import { sesionDe } from './fixtures.js';
import { API } from './mercado.js';
import type { AppPrueba } from './test-app.js';

// Ayudas de las pruebas de la spec 009 (repartidor, recojo con liquidación y entrega con PIN). El pedido se marca
// pagado por SQL (el trigger `orders_generar_pin` le pone su PIN) y el resto va por la API, como en producción.

/** Marca el pedido como pagado sin pasar por Mercado Pago (los pedidos de prueba nacen NO_APLICA). */
export async function marcarPagado(
  t: AppPrueba,
  pedidoId: string,
  envioCents = 500,
): Promise<void> {
  await t.sql`update orders
                 set payment_status = 'PAGADO', paid_at = now(), shipping_cents = ${envioCents},
                     payment_expires_at = coalesce(payment_expires_at, now())
               where id = ${pedidoId}`;
}

export async function pinDe(t: AppPrueba, pedidoId: string): Promise<string> {
  const [f] = await t.sql<
    { pin: string }[]
  >`select delivery_pin as pin from orders where id = ${pedidoId}`;
  return f!.pin;
}

export const repartidor = (t: AppPrueba): Promise<SesionDePrueba> => sesionDe(t, 'REPARTIDOR');

export const tomarApi = (t: AppPrueba, rep: SesionDePrueba, pedidoId: string) =>
  request(t.http).post(`${API}/me/deliveries/${pedidoId}/take`).set(rep.auth);

export const recogerApi = (t: AppPrueba, rep: SesionDePrueba, pedidoId: string, subId: string) =>
  request(t.http).post(`${API}/me/deliveries/${pedidoId}/sub-orders/${subId}/pickup`).set(rep.auth);

export const entregarApi = (t: AppPrueba, rep: SesionDePrueba, pedidoId: string, pin: string) =>
  request(t.http).post(`${API}/me/deliveries/${pedidoId}/deliver`).set(rep.auth).send({ pin });

export const verEntregaApi = (t: AppPrueba, rep: SesionDePrueba, pedidoId: string) =>
  request(t.http).get(`${API}/me/deliveries/${pedidoId}`).set(rep.auth);

/**
 * Lleva un pedido cuyos subpedidos vivos ya están LISTO hasta ENTREGADO: lo paga, un repartidor lo toma, recoge
 * cada subpedido LISTO y entrega con el PIN. Devuelve el repartidor.
 */
export async function entregarComoRepartidor(
  t: AppPrueba,
  pedidoId: string,
  rep?: SesionDePrueba,
): Promise<SesionDePrueba> {
  await marcarPagado(t, pedidoId);
  const r = rep ?? (await repartidor(t));
  await tomarApi(t, r, pedidoId).expect(200);
  const subs = await t.sql<{ id: string }[]>`
    select id from sub_orders where order_id = ${pedidoId} and status = 'LISTO' order by id`;
  for (const s of subs) await recogerApi(t, r, pedidoId, s.id).expect(200);
  await entregarApi(t, r, pedidoId, await pinDe(t, pedidoId)).expect(200);
  return r;
}
