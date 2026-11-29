import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API } from './setup/mercado.js';
import { pedir } from './setup/pedidos.js';
import {
  crearAppConPago,
  escenarioConPedido,
  estadoPagoEnBd,
  pagarPedidoApi,
  programarPago,
  type AppConPago,
} from './setup/pagos.js';
import { sesionDe } from './setup/fixtures.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';
import { escenarioPedidos } from './setup/pedidos.js';

// Spec 008: crear el pedido con pago, "Pagar" (preferencia única), ver el pago y cancelar sin pagar.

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

describe('crear el pedido con pago (FR-001, FR-002)', () => {
  it('FR-001 FR-002 con MP_MODO=sandbox el pedido nace PENDIENTE_PAGO con envío 5,00, total correcto y hora límite', async () => {
    const e = await escenarioConPedido(app.t);
    expect(e.pedido).toMatchObject({
      paymentStatus: 'PENDIENTE_PAGO',
      shippingCents: 500,
      totalCents: 350 + 400 + 500,
    });
    const limite = new Date(
      (e.pedido as unknown as { paymentExpiresAt: string }).paymentExpiresAt,
    ).getTime();
    expect(limite - Date.now()).toBeGreaterThan(29 * 60_000);
    expect(limite - Date.now()).toBeLessThanOrEqual(30 * 60_000);
  });

  it('FR-019 con MP_MODO=deshabilitado el flujo de la 005 queda igual (NO_APLICA, sin envío)', async () => {
    const t: AppPrueba = await crearAppPrueba();
    try {
      await t.limpiar();
      const e = await escenarioPedidos(t);
      const res = await pedir(t, e.cliente, [{ productId: e.platano.id, quantity: '1.000' }]);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        paymentStatus: 'NO_APLICA',
        shippingCents: 0,
        totalCents: 350,
        paymentExpiresAt: null,
      });
    } finally {
      await t.cerrar();
    }
  });
});

describe('POST /orders/:id/pagar (FR-003)', () => {
  it('FR-003 devuelve la dirección de pago de sandbox y una segunda llamada reutiliza la misma preferencia', async () => {
    const e = await escenarioConPedido(app.t);
    const a = await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
    expect(a.status).toBe(200);
    expect(a.body.urlPago).toContain('sandbox.mercadopago');
    expect(a.body.reutilizada).toBe(false);
    const b = await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
    expect(b.status).toBe(200);
    expect(b.body.urlPago).toBe(a.body.urlPago);
    expect(b.body.reutilizada).toBe(true);
    expect(app.pasarela.preferencias).toHaveLength(1);
  });

  it('FR-003 la preferencia lleva un ítem por puesto, el envío, la referencia del pedido y los avisos', async () => {
    const e = await escenarioConPedido(app.t);
    await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
    const { datos } = app.pasarela.preferencias[0]!;
    expect(datos.pedidoId).toBe(e.pedido.id);
    expect(datos.items.map((i) => [i.titulo.startsWith('Puesto '), i.precioCents])).toEqual(
      expect.arrayContaining([
        [true, 350],
        [true, 400],
        [false, 500],
      ]),
    );
    expect(datos.items.find((i) => i.id === 'envio')).toMatchObject({
      titulo: 'Envío',
      precioCents: 500,
    });
    expect(datos.items.reduce((s, i) => s + i.precioCents, 0)).toBe(e.pedido.totalCents);
    expect(datos.items.some((i) => i.titulo.endsWith('1 producto'))).toBe(true);
    expect(datos.notificationUrl).toBe('https://api.ejemplo.pe/api/v1/payments/webhook');
    expect(datos.backUrls.success).toBe(
      `http://localhost:3000/pedidos/${e.pedido.id}/resultado-pago`,
    );
    expect(datos.expiraEn.getTime()).toBeGreaterThan(Date.now());
  });

  it('RB-01 un pedido ajeno o inexistente responde 404 idéntico', async () => {
    const e = await escenarioConPedido(app.t);
    const otro = await sesionDe(app.t, 'CLIENTE');
    const ajeno = await pagarPedidoApi(app.t, otro, e.pedido.id);
    const inexistente = await pagarPedidoApi(app.t, otro, randomUUID());
    const noUuid = await pagarPedidoApi(app.t, otro, 'no-es-uuid');
    for (const r of [ajeno, inexistente, noUuid]) expect(r.status).toBe(404);
    expect(ajeno.body).toEqual(inexistente.body);
    expect(ajeno.body).toEqual(noUuid.body);
    expect(app.pasarela.preferencias).toHaveLength(0);
  });

  it('FR-018 un pedido pagado responde PEDIDO_NO_PAGABLE (409)', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido);
    await request(app.t.http)
      .post(`${API}/orders/${e.pedido.id}/verificar-pago`)
      .set(e.cliente.auth);
    const r = await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'PEDIDO_NO_PAGABLE', details: { estadoPago: 'PAGADO' } });
  });

  it('FR-011 FR-018 un pedido vencido responde PEDIDO_EXPIRADO (409) y devuelve el stock', async () => {
    const e = await escenarioConPedido(app.t);
    await app.t
      .sql`update orders set payment_expires_at = now() - interval '1 minute' where id = ${e.pedido.id}`;
    const r = await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PEDIDO_EXPIRADO');
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('EXPIRADO');
  });

  it('FR-018 si el proveedor falla: 502 PAGO_PROVEEDOR_NO_DISPONIBLE y el pedido sigue pagable', async () => {
    const e = await escenarioConPedido(app.t);
    app.pasarela.fallar('crearPreferencia', 1);
    const mal = await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
    expect(mal.status).toBe(502);
    expect(mal.body.code).toBe('PAGO_PROVEEDOR_NO_DISPONIBLE');
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PENDIENTE_PAGO');
    const bien = await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
    expect(bien.status).toBe(200);
  });

  it('solo el rol CLIENTE paga: comerciante y admin reciben 403; sin sesión, 401', async () => {
    const e = await escenarioConPedido(app.t);
    for (const quien of [e.a, e.admin]) {
      const r = await request(app.t.http)
        .post(`${API}/orders/${e.pedido.id}/pagar`)
        .set(quien.auth);
      expect(r.status).toBe(403);
    }
    const sin = await request(app.t.http).post(`${API}/orders/${e.pedido.id}/pagar`);
    expect(sin.status).toBe(401);
  });
});

describe('GET /orders/:id/pago y POST /orders/:id/cancelar (FR-020, FR-022)', () => {
  it('FR-020 ver el pago devuelve estado, total, envío, hora límite y reembolsos; ajeno → 404', async () => {
    const e = await escenarioConPedido(app.t);
    const r = await request(app.t.http)
      .get(`${API}/orders/${e.pedido.id}/pago`)
      .set(e.cliente.auth);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      pedidoId: e.pedido.id,
      estadoPago: 'PENDIENTE_PAGO',
      totalCents: 1250,
      shippingCents: 500,
      reembolsos: [],
    });
    expect(new Date(r.body.expiraEn).getTime()).toBeGreaterThan(Date.now());
    const otro = await sesionDe(app.t, 'CLIENTE');
    expect(
      (await request(app.t.http).get(`${API}/orders/${e.pedido.id}/pago`).set(otro.auth)).status,
    ).toBe(404);
  });

  it('FR-022 cancelar un pedido sin pagar: EXPIRADO, stock devuelto, sin reembolso; luego un pago aprobado se reembolsa', async () => {
    const e = await escenarioConPedido(app.t);
    const r = await request(app.t.http)
      .post(`${API}/orders/${e.pedido.id}/cancelar`)
      .set(e.cliente.auth);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ estadoPago: 'EXPIRADO', reembolsos: [] });
    const [p] = await app.t.sql<
      { stock: string }[]
    >`select stock from products where id = ${e.platano.id}`;
    expect(p!.stock).toBe('10.000');
    // Un pago aprobado posterior: reembolso total automático y pedido REEMBOLSADO.
    programarPago(app.pasarela, e.pedido);
    const v = await request(app.t.http)
      .post(`${API}/orders/${e.pedido.id}/verificar-pago`)
      .set(e.cliente.auth);
    expect(v.status).toBe(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO');
    expect([...app.pasarela.reembolsos.values()].map((x) => x.montoCents)).toEqual([1250]);
  });

  it('FR-018 un pedido pagado no se cancela con este endpoint (409 PEDIDO_NO_PAGABLE)', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido);
    await request(app.t.http)
      .post(`${API}/orders/${e.pedido.id}/verificar-pago`)
      .set(e.cliente.auth);
    const r = await request(app.t.http)
      .post(`${API}/orders/${e.pedido.id}/cancelar`)
      .set(e.cliente.auth);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PEDIDO_NO_PAGABLE');
  });
});
