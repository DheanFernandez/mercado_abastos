import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API } from './setup/mercado.js';
import {
  crearAppConPago,
  escenarioConPedido,
  estadoPagoEnBd,
  programarPago,
  verificarPagoApi,
  type AppConPago,
  type EscenarioPago,
} from './setup/pagos.js';

// Spec 008, FR-012 y FR-013: el comerciante solo trabaja pedidos pagados, conserva el historial de los reembolsados
// y marca LISTO directo.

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

const bandeja = (sesion: EscenarioPago['a'], query = '') =>
  request(app.t.http).get(`${API}/me/sub-orders${query}`).set(sesion.auth);

const pagar = async (e: EscenarioPago) => {
  programarPago(app.pasarela, e.pedido);
  await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
};

describe('pedidos nunca pagados: invisibles (FR-012, SC-003)', () => {
  it('SC-003 FR-012 un pedido PENDIENTE_PAGO no está en la bandeja y su subpedido es 404 por id y por acción', async () => {
    const e = await escenarioConPedido(app.t);
    const sub = subDe(e, e.puestoA.id).id;
    expect((await bandeja(e.a).expect(200)).body.items).toEqual([]);
    const ver = await request(app.t.http).get(`${API}/me/sub-orders/${sub}`).set(e.a.auth);
    expect(ver.status).toBe(404);
    for (const accion of ['accept', 'ready', 'reject', 'deliver']) {
      const r = await request(app.t.http)
        .post(`${API}/me/sub-orders/${sub}/${accion}`)
        .set(e.a.auth)
        .send({ reason: 'Sin producto hoy' });
      expect(r.status, accion).toBe(404);
    }
    const [s] = await app.t.sql<
      { status: string }[]
    >`select status from sub_orders where id = ${sub}`;
    expect(s!.status).toBe('PENDIENTE');
  });

  it('RB-01 el 404 de un pedido sin pagar es idéntico al de un subpedido inexistente', async () => {
    const e = await escenarioConPedido(app.t);
    const sin = await request(app.t.http)
      .get(`${API}/me/sub-orders/${subDe(e, e.puestoA.id).id}`)
      .set(e.a.auth);
    const noExiste = await request(app.t.http)
      .get(`${API}/me/sub-orders/0b5d8f0e-1d1c-4c63-9c55-1f5a7b9f1a11`)
      .set(e.a.auth);
    expect(sin.status).toBe(404);
    expect(sin.body).toEqual(noExiste.body);
  });

  it('FR-012 RECHAZADO_PAGO y EXPIRADO (nunca pagado) tampoco se ven', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido, { status: 'rejected' });
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('RECHAZADO_PAGO');
    expect((await bandeja(e.a)).body.items).toEqual([]);
    await app.t
      .sql`update orders set payment_expires_at = now() - interval '1 minute' where id = ${e.pedido.id}`;
    await app.t.sql`select expirar_pedidos_no_pagados()`;
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('EXPIRADO');
    expect((await bandeja(e.a)).body.items).toEqual([]);
  });

  it('FR-012 un pedido cancelado antes de pagar y reembolsado por un pago tardío SIGUE sin verse (nunca se aplicó)', async () => {
    const e = await escenarioConPedido(app.t);
    await request(app.t.http)
      .post(`${API}/orders/${e.pedido.id}/cancelar`)
      .set(e.cliente.auth)
      .expect(200);
    programarPago(app.pasarela, e.pedido);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO');
    expect((await bandeja(e.a)).body.items).toEqual([]);
    expect((await bandeja(e.b)).body.items).toEqual([]);
  });
});

describe('pedidos pagados: visibles y operables (FR-012, FR-013)', () => {
  it('FR-012 tras pagar el subpedido aparece, con el estado de pago del pedido', async () => {
    const e = await escenarioConPedido(app.t);
    await pagar(e);
    const r = await bandeja(e.a).expect(200);
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items[0]).toMatchObject({
      id: subDe(e, e.puestoA.id).id,
      status: 'PENDIENTE',
      orderPaymentStatus: 'PAGADO',
    });
    // Cada comerciante solo ve el de su puesto.
    expect((await bandeja(e.b)).body.items.map((s: { id: string }) => s.id)).toEqual([
      subDe(e, e.puestoB.id).id,
    ]);
  });

  it('FR-013 PENDIENTE → LISTO directo (sin ACEPTADO) y luego ENTREGADO; ACEPTADO sigue siendo opcional', async () => {
    const e = await escenarioConPedido(app.t);
    await pagar(e);
    const a = subDe(e, e.puestoA.id).id;
    const listo = await request(app.t.http)
      .post(`${API}/me/sub-orders/${a}/ready`)
      .set(e.a.auth)
      .expect(200);
    expect(listo.body.status).toBe('LISTO');
    expect(
      (
        await request(app.t.http)
          .post(`${API}/me/sub-orders/${a}/deliver`)
          .set(e.a.auth)
          .expect(200)
      ).body.status,
    ).toBe('ENTREGADO');

    const b = subDe(e, e.puestoB.id).id;
    await request(app.t.http).post(`${API}/me/sub-orders/${b}/accept`).set(e.b.auth).expect(200);
    expect(
      (await request(app.t.http).post(`${API}/me/sub-orders/${b}/ready`).set(e.b.auth).expect(200))
        .body.status,
    ).toBe('LISTO');
  });

  it('FR-013 los estados finales son inmutables', async () => {
    const e = await escenarioConPedido(app.t);
    await pagar(e);
    const a = subDe(e, e.puestoA.id).id;
    await request(app.t.http)
      .post(`${API}/me/sub-orders/${a}/reject`)
      .set(e.a.auth)
      .send({ reason: 'Sin producto hoy' })
      .expect(200);
    for (const accion of ['accept', 'ready', 'deliver']) {
      await request(app.t.http)
        .post(`${API}/me/sub-orders/${a}/${accion}`)
        .set(e.a.auth)
        .expect(409);
    }
  });
});

describe('historial: lo pagado y reembolsado se conserva (ajuste del usuario)', () => {
  it('FR-012 rechazar un subpedido pagado lo deja visible como RECHAZADO con la etiqueta de pedido pagado', async () => {
    const e = await escenarioConPedido(app.t);
    await pagar(e);
    const a = subDe(e, e.puestoA.id).id;
    const res = await request(app.t.http)
      .post(`${API}/me/sub-orders/${a}/reject`)
      .set(e.a.auth)
      .send({ reason: 'Sin producto hoy' })
      .expect(200);
    expect(res.body).toMatchObject({
      status: 'RECHAZADO',
      orderPaymentStatus: 'REEMBOLSADO_PARCIAL',
    });
    const tray = (await bandeja(e.a).expect(200)).body.items;
    expect(tray).toHaveLength(1);
    expect(tray[0]).toMatchObject({
      id: a,
      status: 'RECHAZADO',
      orderPaymentStatus: 'REEMBOLSADO_PARCIAL',
    });
  });

  it('FR-012 un pedido pagado y reembolsado POR COMPLETO sigue en la bandeja con "Reembolsado" y es de solo lectura', async () => {
    const e = await escenarioConPedido(app.t);
    await pagar(e);
    for (const [sesion, puesto] of [
      [e.a, e.puestoA],
      [e.b, e.puestoB],
    ] as const) {
      await request(app.t.http)
        .post(`${API}/me/sub-orders/${subDe(e, puesto.id).id}/reject`)
        .set(sesion.auth)
        .send({ reason: 'Sin producto hoy' })
        .expect(200);
    }
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO');
    for (const [sesion, puesto] of [
      [e.a, e.puestoA],
      [e.b, e.puestoB],
    ] as const) {
      const tray = (await bandeja(sesion).expect(200)).body.items;
      expect(tray).toHaveLength(1);
      expect(tray[0]).toMatchObject({
        id: subDe(e, puesto.id).id,
        status: 'RECHAZADO',
        orderPaymentStatus: 'REEMBOLSADO',
      });
      // El detalle también se ve, y sigue siendo final (409 al actuar).
      await request(app.t.http)
        .get(`${API}/me/sub-orders/${subDe(e, puesto.id).id}`)
        .set(sesion.auth)
        .expect(200);
      await request(app.t.http)
        .post(`${API}/me/sub-orders/${subDe(e, puesto.id).id}/accept`)
        .set(sesion.auth)
        .expect(409);
    }
  });

  it('FR-012 el filtro por estado conserva el historial (RECHAZADO) y no mezcla pedidos sin pagar', async () => {
    const e = await escenarioConPedido(app.t);
    await pagar(e);
    await request(app.t.http)
      .post(`${API}/me/sub-orders/${subDe(e, e.puestoA.id).id}/reject`)
      .set(e.a.auth)
      .send({ reason: 'Sin producto hoy' })
      .expect(200);
    const sinPagar = await escenarioConPedido(app.t);
    expect(sinPagar.pedido.paymentStatus).toBe('PENDIENTE_PAGO');
    const historial = (await bandeja(e.a, '?status=RECHAZADO').expect(200)).body.items;
    expect(historial.map((s: { status: string }) => s.status)).toEqual(['RECHAZADO']);
  });
});
