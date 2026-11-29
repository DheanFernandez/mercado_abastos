import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API } from './setup/mercado.js';
import {
  crearAppConPago,
  enviarWebhook,
  escenarioConPedido,
  estadoPagoEnBd,
  firmarWebhook,
  programarPago,
  verificarPagoApi,
  type AppConPago,
  type EscenarioPago,
} from './setup/pagos.js';

// Spec 008: concurrencia contra la BD real. Ningún pedido queda pagado dos veces ni con stock inconsistente, y los
// avisos y verificaciones simultáneos producen un único cambio (SC-002).

const REPETICIONES = 10;

let app: AppConPago;
beforeAll(async () => {
  app = await crearAppConPago();
});
afterAll(async () => {
  await app.t.cerrar();
});
beforeEach(async () => {
  await app.t.limpiar();
  app.pasarela.reiniciar();
});

const subDe = (e: EscenarioPago, puestoId: string) =>
  e.pedido.subOrders.find((s) => s.stall.stallId === puestoId)!;

async function cuenta(tabla: 'payments' | 'refunds', pedidoId: string): Promise<number> {
  const filas = await app.t.sql.unsafe(
    `select count(*)::int as n from ${tabla} where order_id = '${pedidoId}'`,
  );
  return Number(filas[0]!.n);
}

async function auditoriaDe(accion: string, pedidoId: string): Promise<number> {
  const filas = await app.t.sql<{ n: number }[]>`
    select count(*)::int as n from audit_log where action = ${accion} and details ->> 'pedidoId' = ${pedidoId}`;
  return filas[0]!.n;
}

const stockDe = async (productoId: string) =>
  (await app.t.sql<{ s: string }[]>`select stock as s from products where id = ${productoId}`)[0]!
    .s;

describe('RB-03 SC-002 aviso y verificación del mismo pago a la vez', () => {
  it(`SC-002 webhook + verificar-pago simultáneos del mismo pago: un solo cambio a PAGADO (${REPETICIONES} repeticiones)`, async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const e = await escenarioConPedido(app.t);
      const pago = programarPago(app.pasarela, e.pedido);
      const [w, v, v2] = await Promise.all([
        enviarWebhook(app.t, firmarWebhook(pago.id)),
        verificarPagoApi(app.t, e.cliente, e.pedido.id),
        verificarPagoApi(app.t, e.cliente, e.pedido.id),
      ]);
      expect([w.status, v.status, v2.status]).toEqual([200, 200, 200]);
      expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
      expect(await cuenta('payments', e.pedido.id)).toBe(1);
      expect(await auditoriaDe('PAGO_APROBADO', e.pedido.id)).toBe(1);
      expect(await cuenta('refunds', e.pedido.id)).toBe(0);
    }
  });

  it('SC-002 20 avisos idénticos (mismo request-id) y 20 distintos del mismo pago: un solo efecto', async () => {
    const e = await escenarioConPedido(app.t);
    const pago = programarPago(app.pasarela, e.pedido);
    const mismo = firmarWebhook(pago.id);
    const respuestas = await Promise.all([
      ...Array.from({ length: 20 }, () => enviarWebhook(app.t, mismo)),
      ...Array.from({ length: 20 }, () => enviarWebhook(app.t, firmarWebhook(pago.id))),
    ]);
    expect(respuestas.every((r) => r.status === 200)).toBe(true);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
    expect(await cuenta('payments', e.pedido.id)).toBe(1);
    expect(await auditoriaDe('PAGO_APROBADO', e.pedido.id)).toBe(1);
    const [fila] = await app.t.sql<{ n: number }[]>`
      select count(*)::int as n from webhook_events where request_id = ${mismo.headers['x-request-id']!}`;
    expect(fila!.n).toBe(1);
  });
});

describe('dos pagos aprobados a la vez', () => {
  it(`FR-009 dos pagos distintos y aprobados: uno se aplica y el otro se reembolsa, sin interbloqueo (${REPETICIONES} repeticiones)`, async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const e = await escenarioConPedido(app.t);
      const uno = programarPago(app.pasarela, e.pedido);
      const dos = programarPago(app.pasarela, e.pedido);
      const respuestas = await Promise.all([
        enviarWebhook(app.t, firmarWebhook(uno.id)),
        enviarWebhook(app.t, firmarWebhook(dos.id)),
      ]);
      expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
      expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
      expect(await cuenta('payments', e.pedido.id)).toBe(2);
      const aplicados = await app.t.sql<{ n: number }[]>`
        select count(*)::int as n from payments where order_id = ${e.pedido.id} and outcome = 'APLICADO'`;
      expect(aplicados[0]!.n).toBe(1);
      expect(await cuenta('refunds', e.pedido.id)).toBe(1);
    }
  });
});

describe('pago y expiración a la vez', () => {
  it(`FR-011 pago aprobado a tiempo vs. barrido de un pedido vencido: nunca PAGADO con el stock devuelto (${REPETICIONES} repeticiones)`, async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const e = await escenarioConPedido(app.t);
      await app.t
        .sql`update orders set payment_expires_at = now() - interval '1 minute' where id = ${e.pedido.id}`;
      const pago = programarPago(app.pasarela, e.pedido, {
        aprobadoEn: new Date(Date.now() - 5 * 60_000),
      });
      await Promise.all([
        enviarWebhook(app.t, firmarWebhook(pago.id)),
        app.t.sql`select expirar_pedidos_no_pagados()`,
      ]);
      const estado = await estadoPagoEnBd(app.t, e.pedido.id);
      const subs = await app.t.sql<
        { status: string }[]
      >`select status from sub_orders where order_id = ${e.pedido.id}`;
      if (estado === 'PAGADO') {
        // Ganó el pago: los subpedidos siguen vivos y el stock sigue reservado (10 − 1 kg).
        expect(subs.every((s) => s.status === 'PENDIENTE')).toBe(true);
        expect(await cuenta('refunds', e.pedido.id)).toBe(0);
        expect(await stockDe(e.platano.id)).toBe('9.000');
      } else {
        // Ganó la expiración: el pago tardío se reembolsa por completo y el stock volvió una sola vez.
        expect(['EXPIRADO', 'REEMBOLSADO']).toContain(estado);
        expect(subs.every((s) => s.status === 'CANCELADO')).toBe(true);
        expect(await cuenta('refunds', e.pedido.id)).toBe(1);
        expect(await stockDe(e.platano.id)).toBe('10.000');
      }
    }
  });
});

describe('RB-03 rechazar y cancelar a la vez', () => {
  it(`FR-014 rechazar (comerciante) y cancelar (cliente) el mismo subpedido pagado: una sola gana, un solo reembolso, stock devuelto una vez (${REPETICIONES} repeticiones)`, async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const e = await escenarioConPedido(app.t);
      programarPago(app.pasarela, e.pedido);
      await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
      const sub = subDe(e, e.puestoA.id).id;
      const [rechazo, cancelacion] = await Promise.all([
        request(app.t.http)
          .post(`${API}/me/sub-orders/${sub}/reject`)
          .set(e.a.auth)
          .send({ reason: 'Sin producto hoy' }),
        request(app.t.http)
          .post(`${API}/me/orders/${e.pedido.id}/sub-orders/${sub}/cancel`)
          .set(e.cliente.auth),
      ]);
      expect([rechazo.status, cancelacion.status].sort((a, b) => a - b)).toEqual([200, 409]);
      const reembolsos = await app.t.sql<{ monto: string }[]>`
        select amount_cents::text as monto from refunds where sub_order_id = ${sub}`;
      expect(reembolsos).toEqual([{ monto: '350' }]);
      expect(await stockDe(e.platano.id)).toBe('10.000');
      const [m] = await app.t.sql<{ n: number }[]>`
        select count(*)::int as n from stock_movements where type = 'DEVOLUCION' and sub_order_id = ${sub}`;
      expect(m!.n).toBe(1);
    }
  });
});

describe('RB-03 reintentos de reembolso simultáneos', () => {
  it('FR-016 dos "Reintentar" a la vez: uno se aplica, el otro es 409, y el proveedor devuelve el dinero una sola vez', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    app.pasarela.fallar('reembolsar', 1);
    await request(app.t.http)
      .post(`${API}/me/sub-orders/${subDe(e, e.puestoA.id).id}/reject`)
      .set(e.a.auth)
      .send({ reason: 'Sin producto hoy' })
      .expect(200);
    const id = (await app.t.sql<{ id: string }[]>`select id from refunds`)[0]!.id;
    const [r1, r2] = await Promise.all([
      request(app.t.http).post(`${API}/admin/refunds/${id}/reintentar`).set(e.admin.auth),
      request(app.t.http).post(`${API}/admin/refunds/${id}/reintentar`).set(e.admin.auth),
    ]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    expect(app.pasarela.reembolsos.size).toBe(1);
    expect(app.pasarela.llamadasReembolso).toHaveLength(2); // el intento fallido y el único reintento
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO_PARCIAL');
  });
});
