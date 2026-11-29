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
import { sesionDe } from './setup/fixtures.js';

// Spec 008: reembolsos automáticos (parcial por subpedido, total con envío), su fallo y el reintento del admin.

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

async function pedidoPagado(): Promise<EscenarioPago & { pagoId: string }> {
  const e = await escenarioConPedido(app.t);
  const pago = programarPago(app.pasarela, e.pedido);
  await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
  expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
  return { ...e, pagoId: pago.id };
}

const rechazar = (e: EscenarioPago, sesion: EscenarioPago['a'], subId: string) =>
  request(app.t.http)
    .post(`${API}/me/sub-orders/${subId}/reject`)
    .set(sesion.auth)
    .send({ reason: 'Sin producto hoy' });

const reembolsosEnBd = () =>
  app.t.sql<{ tipo: string; monto: string; estado: string; mp: string | null }[]>`
    select type as tipo, amount_cents::text as monto, status as estado, mp_refund_id as mp
      from refunds order by amount_cents`;

describe('reembolso parcial y total (FR-014, FR-015, SC-005)', () => {
  it('SC-005 rechazar un subpedido pagado reembolsa EXACTAMENTE su subtotal con clave de idempotencia', async () => {
    const e = await pedidoPagado();
    await rechazar(e, e.a, subDe(e, e.puestoA.id).id).expect(200);

    expect(app.pasarela.llamadasReembolso).toHaveLength(1);
    expect(app.pasarela.llamadasReembolso[0]).toMatchObject({
      mpPaymentId: e.pagoId,
      montoCents: 350,
    });
    expect(app.pasarela.llamadasReembolso[0]!.claveIdempotencia).toMatch(/^[0-9a-f-]{36}$/);
    expect(await reembolsosEnBd()).toEqual([
      { tipo: 'SUBPEDIDO', monto: '350', estado: 'COMPLETADO', mp: expect.stringMatching(/^ref-/) },
    ]);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO_PARCIAL');
    // El cliente ve el reembolso en el detalle de su pago.
    const pago = await request(app.t.http)
      .get(`${API}/orders/${e.pedido.id}/pago`)
      .set(e.cliente.auth)
      .expect(200);
    expect(pago.body.reembolsos).toEqual([
      expect.objectContaining({ tipo: 'SUBPEDIDO', montoCents: 350, estado: 'COMPLETADO' }),
    ]);
  });

  it('SC-005 rechazar el último subpedido suma el envío: el pedido queda REEMBOLSADO por el total', async () => {
    const e = await pedidoPagado();
    await rechazar(e, e.a, subDe(e, e.puestoA.id).id).expect(200);
    await rechazar(e, e.b, subDe(e, e.puestoB.id).id).expect(200);
    expect(await reembolsosEnBd()).toEqual(
      [
        { tipo: 'SUBPEDIDO', monto: '350', estado: 'COMPLETADO', mp: expect.any(String) },
        { tipo: 'SUBPEDIDO', monto: '400', estado: 'COMPLETADO', mp: expect.any(String) },
        { tipo: 'ENVIO', monto: '500', estado: 'COMPLETADO', mp: expect.any(String) },
      ].sort((x, y) => Number(x.monto) - Number(y.monto)),
    );
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO');
    const total = [...app.pasarela.reembolsos.values()].reduce((s, r) => s + r.montoCents, 0);
    expect(total).toBe(e.pedido.totalCents);
  });

  it('FR-014 el cliente que cancela un subpedido PENDIENTE de un pedido pagado recibe su reembolso', async () => {
    const e = await pedidoPagado();
    await request(app.t.http)
      .post(`${API}/me/orders/${e.pedido.id}/sub-orders/${subDe(e, e.puestoB.id).id}/cancel`)
      .set(e.cliente.auth)
      .expect(200);
    expect([...app.pasarela.reembolsos.values()].map((r) => r.montoCents)).toEqual([400]);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO_PARCIAL');
  });

  it('FR-014 rechazar desde ACEPTADO también reembolsa; ENTREGADO/LISTO no se rechazan', async () => {
    const e = await pedidoPagado();
    const sub = subDe(e, e.puestoA.id).id;
    await request(app.t.http).post(`${API}/me/sub-orders/${sub}/accept`).set(e.a.auth).expect(200);
    await rechazar(e, e.a, sub).expect(200);
    expect([...app.pasarela.reembolsos.values()].map((r) => r.montoCents)).toEqual([350]);
    const otro = subDe(e, e.puestoB.id).id;
    await request(app.t.http).post(`${API}/me/sub-orders/${otro}/ready`).set(e.b.auth).expect(200);
    await rechazar(e, e.b, otro).expect(409);
  });

  it('FR-015 un pedido sin pago (NO_APLICA) no genera reembolsos', async () => {
    const t2 = await crearAppConPago({ env: { MP_MODO: 'deshabilitado' } });
    try {
      await t2.t.limpiar();
      const e = await escenarioConPedido(t2.t);
      expect(e.pedido.paymentStatus).toBe('NO_APLICA');
      await request(t2.t.http)
        .post(`${API}/me/sub-orders/${e.pedido.subOrders[0]!.id}/reject`)
        .set(e.a.auth)
        .send({ reason: 'Sin producto hoy' });
      expect(t2.pasarela.llamadasReembolso).toHaveLength(0);
      expect(await t2.t.sql`select 1 from refunds`).toHaveLength(0);
    } finally {
      await t2.t.cerrar();
    }
  });
});

describe('fallo del proveedor y reintento del admin (FR-016, SC-007)', () => {
  it('FR-016 si el proveedor falla el rechazo se confirma, el reembolso queda FALLIDO y el pedido sigue PAGADO', async () => {
    const e = await pedidoPagado();
    app.pasarela.fallar('reembolsar', 1);
    await rechazar(e, e.a, subDe(e, e.puestoA.id).id).expect(200);
    const [r] = await app.t.sql<{ estado: string; codigo: string; intentos: number }[]>`
      select status as estado, error_code as codigo, attempts as intentos from refunds`;
    expect(r).toEqual({ estado: 'FALLIDO', codigo: 'PROVEEDOR_NO_DISPONIBLE', intentos: 1 });
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
    const [s] = await app.t.sql<
      { status: string }[]
    >`select status from sub_orders where id = ${subDe(e, e.puestoA.id).id}`;
    expect(s!.status).toBe('RECHAZADO');
  });

  it('SC-007 el admin ve el FALLIDO y "Reintentar" lo completa con la MISMA clave, sin duplicar', async () => {
    const e = await pedidoPagado();
    app.pasarela.fallar('reembolsar', 1);
    await rechazar(e, e.a, subDe(e, e.puestoA.id).id).expect(200);

    const lista = await request(app.t.http)
      .get(`${API}/admin/refunds`)
      .set(e.admin.auth)
      .expect(200);
    expect(lista.body).toHaveLength(1);
    expect(lista.body[0]).toMatchObject({
      estado: 'FALLIDO',
      codigoError: 'PROVEEDOR_NO_DISPONIBLE',
      montoCents: 350,
    });
    const id = lista.body[0].id as string;

    const r = await request(app.t.http)
      .post(`${API}/admin/refunds/${id}/reintentar`)
      .set(e.admin.auth)
      .expect(200);
    expect(r.body).toMatchObject({ id, estado: 'COMPLETADO' });
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO_PARCIAL');
    // Mismas claves en el intento fallido y en el reintento; el proveedor devolvió el dinero una sola vez.
    expect(app.pasarela.llamadasReembolso).toHaveLength(2);
    expect(app.pasarela.llamadasReembolso[0]!.claveIdempotencia).toBe(
      app.pasarela.llamadasReembolso[1]!.claveIdempotencia,
    );
    expect(app.pasarela.reembolsos.size).toBe(1);
    // La lista por defecto ya no lo muestra; uno COMPLETADO no se reintenta.
    expect(
      (await request(app.t.http).get(`${API}/admin/refunds`).set(e.admin.auth).expect(200)).body,
    ).toEqual([]);
    await request(app.t.http)
      .post(`${API}/admin/refunds/${id}/reintentar`)
      .set(e.admin.auth)
      .expect(409);
  });

  it('FR-016 un reintento que vuelve a fallar sigue FALLIDO (intentos 2) y se puede reintentar de nuevo', async () => {
    const e = await pedidoPagado();
    app.pasarela.fallar('reembolsar', 2);
    await rechazar(e, e.a, subDe(e, e.puestoA.id).id).expect(200);
    const id = (await app.t.sql<{ id: string }[]>`select id from refunds`)[0]!.id;
    const r = await request(app.t.http)
      .post(`${API}/admin/refunds/${id}/reintentar`)
      .set(e.admin.auth)
      .expect(200);
    expect(r.body).toMatchObject({ estado: 'FALLIDO', intentos: 2 });
    await request(app.t.http)
      .post(`${API}/admin/refunds/${id}/reintentar`)
      .set(e.admin.auth)
      .expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO_PARCIAL');
  });

  it('FR-016 un SOLICITADO atascado (el proceso murió tras confirmar) se reintenta como un FALLIDO', async () => {
    const e = await pedidoPagado();
    app.pasarela.fallar('reembolsar'); // siempre: simula que nunca llegó a ejecutarse
    await rechazar(e, e.a, subDe(e, e.puestoA.id).id).expect(200);
    app.pasarela.dejarDeFallar();
    const id = (await app.t.sql<{ id: string }[]>`select id from refunds`)[0]!.id;
    await app.t
      .sql`update refunds set status = 'SOLICITADO', error_code = null, updated_at = now() - interval '5 minutes' where id = ${id}`;
    const lista = await request(app.t.http)
      .get(`${API}/admin/refunds`)
      .set(e.admin.auth)
      .expect(200);
    expect(lista.body.map((x: { id: string }) => x.id)).toContain(id);
    const r = await request(app.t.http)
      .post(`${API}/admin/refunds/${id}/reintentar`)
      .set(e.admin.auth)
      .expect(200);
    expect(r.body.estado).toBe('COMPLETADO');
  });

  it('solo ADMIN ve y reintenta reembolsos (403 al resto, 401 sin sesión, 404 si no existe)', async () => {
    const e = await pedidoPagado();
    for (const quien of [e.cliente, e.a]) {
      await request(app.t.http).get(`${API}/admin/refunds`).set(quien.auth).expect(403);
      await request(app.t.http)
        .post(`${API}/admin/refunds/${e.pedido.id}/reintentar`)
        .set(quien.auth)
        .expect(403);
    }
    await request(app.t.http).get(`${API}/admin/refunds`).expect(401);
    const admin = await sesionDe(app.t, 'ADMIN');
    await request(app.t.http)
      .post(`${API}/admin/refunds/${e.pedido.id}/reintentar`)
      .set(admin.auth)
      .expect(404);
    await request(app.t.http)
      .post(`${API}/admin/refunds/no-es-uuid/reintentar`)
      .set(admin.auth)
      .expect(404);
  });
});

describe('reembolso de pagos duplicados y tardíos (FR-009)', () => {
  it('FR-009 un segundo pago aprobado se reembolsa por completo y no cambia el pedido', async () => {
    const e = await pedidoPagado();
    const dos = programarPago(app.pasarela, e.pedido);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
    const reembolsos = [...app.pasarela.reembolsos.values()];
    expect(reembolsos).toHaveLength(1);
    expect(reembolsos[0]).toMatchObject({ mpPaymentId: dos.id, montoCents: e.pedido.totalCents });
  });

  it('FR-009 un pago aprobado en un pedido EXPIRADO se reembolsa y el pedido queda REEMBOLSADO', async () => {
    const e = await escenarioConPedido(app.t);
    await app.t
      .sql`update orders set payment_expires_at = now() - interval '1 minute' where id = ${e.pedido.id}`;
    await app.t.sql`select expirar_pedidos_no_pagados()`;
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('EXPIRADO');
    programarPago(app.pasarela, e.pedido);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO');
    expect([...app.pasarela.reembolsos.values()].map((r) => r.montoCents)).toEqual([1250]);
  });
});
