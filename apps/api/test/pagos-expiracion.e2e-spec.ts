import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API } from './setup/mercado.js';
import {
  crearAppConPago,
  escenarioConPedido,
  estadoPagoEnBd,
  pagarPedidoApi,
  type AppConPago,
} from './setup/pagos.js';

// Spec 008: expiración de pedidos no pagados (barrido, verificación perezosa) y la migración condicionada de pg_cron.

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

const vencer = (pedidoId: string, minutos = 1) =>
  app.t
    .sql`update orders set payment_expires_at = now() - make_interval(mins => ${minutos}) where id = ${pedidoId}`;

const stock = async (productoId: string) =>
  (await app.t.sql<{ s: string }[]>`select stock as s from products where id = ${productoId}`)[0]!
    .s;

describe('expiración (FR-011, SC-004)', () => {
  it('FR-011 el barrido expira lo vencido: pedido EXPIRADO, subpedidos CANCELADO "Pago no realizado" y stock devuelto', async () => {
    const e = await escenarioConPedido(app.t);
    expect(await stock(e.platano.id)).toBe('9.000');
    await vencer(e.pedido.id);
    await app.t.sql`select expirar_pedidos_no_pagados()`;
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('EXPIRADO');
    expect(await stock(e.platano.id)).toBe('10.000');
    expect(await stock(e.palta.id)).toBe('12.000');
    const subs = await app.t.sql<
      { status: string; reason: string }[]
    >`select status, reason from sub_orders where order_id = ${e.pedido.id}`;
    expect(subs.every((s) => s.status === 'CANCELADO' && s.reason === 'Pago no realizado')).toBe(
      true,
    );
  });

  it('SC-004 un pedido sin vencer no se toca; uno vencido hace 31 minutos se expira', async () => {
    const vigente = await escenarioConPedido(app.t);
    await app.t.sql`select expirar_pedidos_no_pagados()`;
    expect(await estadoPagoEnBd(app.t, vigente.pedido.id)).toBe('PENDIENTE_PAGO');
    const viejo = await escenarioConPedido(app.t);
    await vencer(viejo.pedido.id, 1);
    await app.t.sql`select expirar_pedidos_no_pagados()`;
    expect(await estadoPagoEnBd(app.t, viejo.pedido.id)).toBe('EXPIRADO');
  });

  it('FR-011 el estado se corrige al CONSULTAR el pedido, sin esperar al barrido (verificación perezosa)', async () => {
    const e = await escenarioConPedido(app.t);
    await vencer(e.pedido.id);
    const detalle = await request(app.t.http)
      .get(`${API}/me/orders/${e.pedido.id}`)
      .set(e.cliente.auth)
      .expect(200);
    expect(detalle.body.paymentStatus).toBe('EXPIRADO');
    expect(detalle.body.status).toBe('CANCELADO');
    expect(await stock(e.platano.id)).toBe('10.000');
  });

  it('FR-011 "Mis pedidos" también muestra EXPIRADO un pedido vencido', async () => {
    const e = await escenarioConPedido(app.t);
    await vencer(e.pedido.id);
    const lista = await request(app.t.http).get(`${API}/me/orders`).set(e.cliente.auth).expect(200);
    expect(lista.body.items.map((p: { paymentStatus: string }) => p.paymentStatus)).toEqual([
      'EXPIRADO',
    ]);
  });

  it('FR-011 GET /orders/:id/pago y pagar un pedido vencido lo expiran; pagar responde PEDIDO_EXPIRADO', async () => {
    const e = await escenarioConPedido(app.t);
    await vencer(e.pedido.id);
    const pago = await request(app.t.http)
      .get(`${API}/orders/${e.pedido.id}/pago`)
      .set(e.cliente.auth)
      .expect(200);
    expect(pago.body.estadoPago).toBe('EXPIRADO');
    const r = await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PEDIDO_EXPIRADO');
  });

  it('FR-011 el barrido no pisa a un pedido que otra transacción está pagando (SKIP LOCKED)', async () => {
    const e = await escenarioConPedido(app.t);
    await vencer(e.pedido.id);
    let n = -1;
    await app.t.sql.begin(async (tx) => {
      await tx`select 1 from orders where id = ${e.pedido.id} for update`;
      // Otra conexión barre mientras esta transacción tiene el pedido bloqueado: no espera ni lo expira.
      const otra = await app.t.sql`select expirar_pedidos_no_pagados() as n`;
      n = Number(otra[0]!.n);
    });
    expect(n).toBe(0);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PENDIENTE_PAGO');
    await app.t.sql`select expirar_pedidos_no_pagados()`;
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('EXPIRADO');
  });
});

describe('migración condicionada de pg_cron (T053)', () => {
  const MIGRACION = resolve(__dirname, '../../../supabase/migrations/20261129060500_pago_cron.sql');

  it('sin pg_cron (Docker local) se aplica sin error, sin crear la extensión ni trabajos, y repetirla es inocua', async () => {
    const sql = await readFile(MIGRACION, 'utf8');
    await app.t.sql.unsafe(sql);
    await app.t.sql.unsafe(sql);
    expect(await app.t.sql`select 1 from pg_extension where extname = 'pg_cron'`).toHaveLength(0);
    expect(await app.t.sql`select 1 from pg_namespace where nspname = 'cron'`).toHaveLength(0);
  });

  it('SC-004 la migración agenda cada 5 minutos la expiración y a diario la purga de 30 días (texto del SQL)', async () => {
    const sql = await readFile(MIGRACION, 'utf8');
    expect(sql).toContain("pg_available_extensions WHERE name = 'pg_cron'");
    expect(sql).toContain(
      "'expirar-pedidos-no-pagados', '*/5 * * * *', 'select public.expirar_pedidos_no_pagados()'",
    );
    expect(sql).toContain("'purgar-webhook-events', '0 3 * * *'");
    expect(sql).toContain("interval '30 days'");
  });
});
