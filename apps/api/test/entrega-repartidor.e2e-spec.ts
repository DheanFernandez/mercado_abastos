import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  entregarApi,
  marcarPagado,
  pinDe,
  recogerApi,
  repartidor,
  tomarApi,
  verEntregaApi,
} from './setup/entregas.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  DIRECCION_PRUEBA,
  pedidoDeDos,
  subpedidoDe,
  type EscenarioPedidos,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Spec 009 (repartidor, recojo con liquidación y entrega con PIN): las cuatro pruebas de integración del modo EXPRESS.
// Montos del escenario: puesto A = 0,5 kg de plátano × 3,50 = 175 céntimos; puesto B = 2 paltas × 2,00 = 400.

let t: AppPrueba;
let e: EscenarioPedidos;

beforeAll(async () => {
  t = await crearAppPrueba();
  await t.limpiar();
  e = await escenarioPedidos(t);
  // Stock holgado: estas pruebas crean varios pedidos y no prueban el agotamiento.
  await t.sql`update products set stock = 1000 where id in (${e.platano.id}, ${e.palta.id})`;
});
afterAll(async () => {
  await t.cerrar();
});

const comerciante = (subId: string, ruta: string, c = e.a) =>
  request(t.http).post(`${API}/me/sub-orders/${subId}/${ruta}`).set(c.auth);

/** Pedido de dos puestos con ambos subpedidos LISTO y ya pagado (el PIN lo genera el trigger al pagar). */
async function pedidoListoYPagado() {
  const p = await pedidoDeDos(t, e);
  const sa = subpedidoDe(p, e.puestoA.id).id;
  const sb = subpedidoDe(p, e.puestoB.id).id;
  await comerciante(sa, 'ready').expect(200);
  await comerciante(sb, 'ready', e.b).expect(200);
  await marcarPagado(t, p.id);
  return { id: p.id, sa, sb };
}

const contar = async (tabla: 'settlements' | 'audit', donde: string): Promise<number> => {
  const filas =
    tabla === 'settlements'
      ? await t.sql<
          { n: string }[]
        >`select count(*) as n from settlements where order_id = ${donde}`
      : await t.sql<{ n: string }[]>`select count(*) as n from audit_log where action = ${donde}`;
  return Number(filas[0]!.n);
};

describe('RB-04 tomar un pedido: solo un repartidor lo obtiene', () => {
  it('RB-04 dos repartidores toman el mismo pedido a la vez: uno recibe 200 y el otro 409 PEDIDO_YA_ASIGNADO', async () => {
    const r1 = await repartidor(t);
    const r2 = await repartidor(t);
    for (let ronda = 0; ronda < 5; ronda++) {
      const p = await pedidoListoYPagado();
      const [x, y] = await Promise.all([tomarApi(t, r1, p.id), tomarApi(t, r2, p.id)]);
      expect([x.status, y.status].sort((a, b) => a - b)).toEqual([200, 409]);
      const perdedor = x.status === 409 ? x : y;
      expect(perdedor.body).toMatchObject({ statusCode: 409, code: 'PEDIDO_YA_ASIGNADO' });
      const ganador = x.status === 200 ? r1 : r2;
      const [fila] = await t.sql<{ courier_id: string }[]>`
        select courier_id from orders where id = ${p.id}`;
      expect(fila!.courier_id).toBe(ganador.usuario.id);
      const [{ n }] = await t.sql<{ n: string }[]>`
        select count(*) as n from audit_log where action = 'PEDIDO_TOMADO' and entity_id = ${p.id}`.then(
        (f) => f as { n: string }[],
      );
      expect(Number(n)).toBe(1);
      // Se libera para no acumular activos entre rondas.
      await t.sql`update orders set courier_id = null where id = ${p.id}`;
    }
  });

  it('FR-003 un repartidor no pasa de 3 pedidos activos, ni siquiera tomándolos todos a la vez', async () => {
    const r = await repartidor(t);
    const pedidos = [];
    for (let i = 0; i < 5; i++) pedidos.push(await pedidoListoYPagado());
    const respuestas = await Promise.all(pedidos.map((p) => tomarApi(t, r, p.id)));
    expect(respuestas.filter((x) => x.status === 200)).toHaveLength(3);
    const rechazadas = respuestas.filter((x) => x.status === 409);
    expect(rechazadas).toHaveLength(2);
    for (const x of rechazadas) expect(x.body.code).toBe('LIMITE_ENTREGAS_ACTIVAS');
    const [{ n }] = await t.sql<{ n: string }[]>`
      select count(*) as n from orders where courier_id = ${r.usuario.id}`.then(
      (f) => f as { n: string }[],
    );
    expect(Number(n)).toBe(3);
  });
});

describe('FR-005 recoger: una sola liquidación por subpedido', () => {
  it('FR-005 RB-12 recoger dos veces (o a la vez) no duplica la liquidación; un subpedido no LISTO no se recoge', async () => {
    const p = await pedidoListoYPagado();
    const rep = await repartidor(t);
    await tomarApi(t, rep, p.id).expect(200);

    const [x, y] = await Promise.all([
      recogerApi(t, rep, p.id, p.sa),
      recogerApi(t, rep, p.id, p.sa),
    ]);
    expect([x.status, y.status].sort((a, b) => a - b)).toEqual([200, 409]);
    expect((x.status === 409 ? x : y).body).toMatchObject({ code: 'TRANSICION_INVALIDA' });
    await recogerApi(t, rep, p.id, p.sa).expect(409);

    const liquidaciones = await t.sql<
      { sub_order_id: string; stall_id: string; courier_id: string; amount_cents: string }[]
    >`select sub_order_id, stall_id, courier_id, amount_cents::text from settlements where order_id = ${p.id}`;
    expect(liquidaciones).toEqual([
      {
        sub_order_id: p.sa,
        stall_id: e.puestoA.id,
        courier_id: rep.usuario.id,
        amount_cents: '175',
      },
    ]);
    expect(await contar('settlements', p.id)).toBe(1);

    // El comerciante ve "recogido" con el monto pagado y ya no puede rechazar ni cancelar.
    const visto = await request(t.http)
      .get(`${API}/me/sub-orders/${p.sa}`)
      .set(e.a.auth)
      .expect(200);
    expect(visto.body).toMatchObject({ status: 'RECOGIDO', settledCents: 175 });
    await comerciante(p.sa, 'reject').send({ reason: 'Ya no lo tengo' }).expect(409);
    await request(t.http)
      .post(`${API}/me/orders/${p.id}/sub-orders/${p.sa}/cancel`)
      .set(e.cliente.auth)
      .expect(409);

    // Un subpedido que aún no está LISTO no se puede recoger ni deja liquidación.
    const q = await pedidoDeDos(t, e);
    await marcarPagado(t, q.id);
    await tomarApi(t, rep, q.id).expect(200);
    const pendiente = subpedidoDe(q, e.puestoB.id).id;
    const r = await recogerApi(t, rep, q.id, pendiente).expect(409);
    expect(r.body).toMatchObject({
      code: 'TRANSICION_INVALIDA',
      details: { estadoActual: 'PENDIENTE' },
    });
    expect(await contar('settlements', q.id)).toBe(0);
  });
});

describe('FR-010 entregar con PIN', () => {
  it('FR-010 un PIN incorrecto no entrega; 5 fallos bloquean hasta que el admin libera; el PIN correcto entrega', async () => {
    const p = await pedidoListoYPagado();
    const rep = await repartidor(t);
    await tomarApi(t, rep, p.id).expect(200);
    const pin = await pinDe(t, p.id);
    const malo = pin === '0000' ? '1111' : '0000';

    // Con algo por recoger no se puede entregar y el intento no gasta PIN.
    await recogerApi(t, rep, p.id, p.sa).expect(200);
    const antes = await entregarApi(t, rep, p.id, malo).expect(409);
    expect(antes.body).toMatchObject({ code: 'ENTREGA_NO_LISTA' });
    await recogerApi(t, rep, p.id, p.sb).expect(200);

    // El cliente ve su PIN; el repartidor, no.
    const cliente = await request(t.http)
      .get(`${API}/me/orders/${p.id}`)
      .set(e.cliente.auth)
      .expect(200);
    expect(cliente.body.deliveryPin).toBe(pin);
    const detalle = await verEntregaApi(t, rep, p.id).expect(200);
    expect(JSON.stringify(detalle.body)).not.toContain(pin);
    expect(detalle.body).toMatchObject({ canDeliver: true, attemptsLeft: 5, blocked: false });

    const primero = await entregarApi(t, rep, p.id, malo).expect(400);
    expect(primero.body).toMatchObject({
      code: 'PIN_INCORRECTO',
      details: { intentosRestantes: 4 },
    });
    for (let i = 0; i < 3; i++) await entregarApi(t, rep, p.id, malo).expect(400);
    const quinto = await entregarApi(t, rep, p.id, malo).expect(423);
    expect(quinto.body.code).toBe('ENTREGA_BLOQUEADA');
    // Bloqueada: ni el PIN correcto entrega.
    await entregarApi(t, rep, p.id, pin).expect(423);
    const [bloqueado] = await t.sql<
      { status: string }[]
    >`select status from sub_orders where id = ${p.sa}`;
    expect(bloqueado!.status).toBe('RECOGIDO');

    // Solo el admin la libera (el repartidor no puede: 403).
    await request(t.http)
      .post(`${API}/admin/orders/${p.id}/unlock-delivery`)
      .set(rep.auth)
      .expect(403);
    await request(t.http)
      .post(`${API}/admin/orders/${p.id}/unlock-delivery`)
      .set(e.admin.auth)
      .expect(204);
    const entregado = await entregarApi(t, rep, p.id, pin).expect(200);
    expect(entregado.body).toMatchObject({ status: 'ENTREGADO', active: false, customer: null });

    const subs = await t.sql<
      { status: string }[]
    >`select status from sub_orders where order_id = ${p.id}`;
    expect(subs.map((s) => s.status)).toEqual(['ENTREGADO', 'ENTREGADO']);
    // Ganancia = envío del pedido (500) y entregar de nuevo es idempotente.
    const mias = await request(t.http).get(`${API}/me/deliveries`).set(rep.auth).expect(200);
    expect(mias.body.earningsCents).toBe(500);
    await entregarApi(t, rep, p.id, pin).expect(200);
    expect(await contar('audit', 'PEDIDO_ENTREGADO')).toBeGreaterThanOrEqual(1);
  });
});

describe('RB-01 aislamiento entre repartidores', () => {
  it('RB-01 FR-014 un repartidor no ve ni toca el pedido de otro (404 idéntico) y nunca recibe datos de pago', async () => {
    const p = await pedidoListoYPagado();
    const r1 = await repartidor(t);
    const r2 = await repartidor(t);
    await tomarApi(t, r1, p.id).expect(200);
    const pin = await pinDe(t, p.id);

    const ajeno = [
      await verEntregaApi(t, r2, p.id),
      await recogerApi(t, r2, p.id, p.sa),
      await entregarApi(t, r2, p.id, pin),
    ];
    const inexistente = [
      await verEntregaApi(t, r2, randomUUID()),
      await recogerApi(t, r2, randomUUID(), p.sa),
      await entregarApi(t, r2, randomUUID(), pin),
    ];
    ajeno.forEach((res, i) => {
      expect(res.status).toBe(404);
      expect(res.body).toEqual(inexistente[i]!.body);
    });
    // Ni el intento sobre el ajeno gasta intentos de PIN ni cambia estados.
    const [o] = await t.sql<{ pin_attempts: number; delivered_at: Date | null }[]>`
      select pin_attempts, delivered_at from orders where id = ${p.id}`;
    expect(o).toMatchObject({ pin_attempts: 0, delivered_at: null });
    const [s] = await t.sql<{ status: string }[]>`select status from sub_orders where id = ${p.sa}`;
    expect(s!.status).toBe('LISTO');

    // El pedido tomado ya no es "disponible" para nadie; los disponibles no traen datos del cliente ni de pago.
    const libre = await pedidoListoYPagado();
    const disponibles = await request(t.http)
      .get(`${API}/me/deliveries/available`)
      .set(r2.auth)
      .expect(200);
    const ids = disponibles.body.items.map((i: { orderId: string }) => i.orderId);
    expect(ids).toContain(libre.id);
    expect(ids).not.toContain(p.id);
    const propio = (await verEntregaApi(t, r1, p.id).expect(200)).body;
    const texto = JSON.stringify([disponibles.body, propio]);
    for (const prohibido of [
      'paymentStatus',
      'totalCents',
      'deliveryPin',
      'mp_',
      'mpPaymentId',
      'refund',
      pin,
    ]) {
      expect(texto, prohibido).not.toContain(prohibido);
    }
    // Sí ve nombre y teléfono del cliente en su pedido activo, y los puestos con su monto a pagar.
    expect(propio.customer).toEqual({
      name: expect.any(String),
      phone: '987654321',
      address: DIRECCION_PRUEBA,
    });
    expect(
      propio.stops
        .map((x: { amountToPayCents: number }) => x.amountToPayCents)
        .sort((a: number, b: number) => a - b),
    ).toEqual([175, 400]);
    expect(disponibles.body.items[0]).not.toHaveProperty('customer');

    const [guardada] = await t.sql<
      { a: string }[]
    >`select delivery_address as a from orders where id = ${p.id}`;
    expect(guardada!.a).toBe(DIRECCION_PRUEBA);
    // Los pedidos anteriores a la dirección quedan con NULL y se muestran como "Sin dirección" (null en la API).
    await t.sql`update orders set delivery_address = null where id = ${p.id}`;
    expect((await verEntregaApi(t, r1, p.id).expect(200)).body.customer.address).toBeNull();

    // Otros roles no entran a las rutas del repartidor.
    await request(t.http).get(`${API}/me/deliveries/available`).set(e.cliente.auth).expect(403);
    await request(t.http).get(`${API}/me/deliveries`).set(e.a.auth).expect(403);
  });
});
