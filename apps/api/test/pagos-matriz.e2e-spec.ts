import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  crearAppConPago,
  enviarWebhook,
  escenarioConPedido,
  estadoPagoEnBd,
  firmarWebhook,
  pagarPedidoApi,
  programarPago,
  verificarPagoApi,
  type AppConPago,
} from './setup/pagos.js';

// Spec 008: matriz de decisión de pagos por HTTP (research R5): rechazo y reintento, pago pendiente, pagos fuera de
// plazo y tras la cancelación. Cada celda tiene su prueba SQL en pagos-funciones-sql; aquí se recorre de punta a punta.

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

const refundsDe = (pedidoId: string) =>
  app.t.sql<{ tipo: string; monto: string; estado: string }[]>`
    select type as tipo, amount_cents::text as monto, status as estado from refunds where order_id = ${pedidoId}`;

describe('rechazo, reintento y pago pendiente (FR-007)', () => {
  it('FR-007 rechazado → RECHAZADO_PAGO; el reintento reutiliza la MISMA preferencia y al aprobarse → PAGADO', async () => {
    const e = await escenarioConPedido(app.t);
    const primera = await pagarPedidoApi(app.t, e.cliente, e.pedido.id).expect(200);
    programarPago(app.pasarela, e.pedido, { status: 'rejected' });
    expect((await verificarPagoApi(app.t, e.cliente, e.pedido.id)).body.estadoPago).toBe(
      'RECHAZADO_PAGO',
    );

    const segunda = await pagarPedidoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(segunda.body.urlPago).toBe(primera.body.urlPago);
    expect(app.pasarela.preferencias).toHaveLength(1);

    programarPago(app.pasarela, e.pedido);
    const r = await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(r.body).toEqual({ estadoPago: 'PAGADO', pagado: true, pagoEnProceso: false });
  });

  it('FR-007 un pago pendiente no cambia el estado y, si luego se aprueba antes de expirar, → PAGADO', async () => {
    const e = await escenarioConPedido(app.t);
    const pago = programarPago(app.pasarela, e.pedido, { status: 'pending' });
    const pendiente = await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(pendiente.body).toEqual({
      estadoPago: 'PENDIENTE_PAGO',
      pagado: false,
      pagoEnProceso: true,
    });
    app.pasarela.registrarPago({ ...pago, referenciaExterna: e.pedido.id, status: 'approved' });
    const aprobado = await enviarWebhook(app.t, firmarWebhook(pago.id));
    expect(aprobado.status).toBe(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
    expect(await app.t.sql`select 1 from payments where order_id = ${e.pedido.id}`).toHaveLength(1);
  });

  it('FR-007 el rechazo de otro intento NO revierte un pedido ya pagado', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    const rechazado = programarPago(app.pasarela, e.pedido, { status: 'rejected' });
    await enviarWebhook(app.t, firmarWebhook(rechazado.id)).expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
  });
});

describe('pagos fuera de plazo (FR-009, FR-011, FR-022)', () => {
  it('FR-011 vencido pero sin barrer: un pago aprobado DENTRO del plazo vale (la espera de la red no penaliza al cliente)', async () => {
    const e = await escenarioConPedido(app.t);
    await app.t
      .sql`update orders set payment_expires_at = now() - interval '2 minutes' where id = ${e.pedido.id}`;
    programarPago(app.pasarela, e.pedido, { aprobadoEn: new Date(Date.now() - 10 * 60_000) });
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
    expect(await refundsDe(e.pedido.id)).toEqual([]);
  });

  it('FR-009 vencido y aprobado FUERA de plazo: se expira, se devuelve el stock y se reembolsa el total', async () => {
    const e = await escenarioConPedido(app.t);
    await app.t
      .sql`update orders set payment_expires_at = now() - interval '2 minutes' where id = ${e.pedido.id}`;
    programarPago(app.pasarela, e.pedido, { aprobadoEn: new Date() });
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO');
    expect(await refundsDe(e.pedido.id)).toEqual([
      { tipo: 'TOTAL', monto: '1250', estado: 'COMPLETADO' },
    ]);
    const [p] = await app.t.sql<
      { stock: string }[]
    >`select stock from products where id = ${e.platano.id}`;
    expect(p!.stock).toBe('10.000');
  });

  it('FR-022 un pago aprobado tras cancelar el pedido: reembolso total automático y REEMBOLSADO', async () => {
    const e = await escenarioConPedido(app.t);
    await app.t.sql`select 1`;
    const { default: request } = await import('supertest');
    await request(app.t.http)
      .post(`/api/v1/orders/${e.pedido.id}/cancelar`)
      .set(e.cliente.auth)
      .expect(200);
    programarPago(app.pasarela, e.pedido);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO');
    expect(await refundsDe(e.pedido.id)).toEqual([
      { tipo: 'TOTAL', monto: '1250', estado: 'COMPLETADO' },
    ]);
  });

  it('FR-009 con un pago tardío y un duplicado a la vez: un reembolso TOTAL y el otro DUPLICADO, ambos por completo', async () => {
    const e = await escenarioConPedido(app.t);
    await app.t
      .sql`update orders set payment_expires_at = now() - interval '1 minute' where id = ${e.pedido.id}`;
    await app.t.sql`select expirar_pedidos_no_pagados()`;
    programarPago(app.pasarela, e.pedido);
    programarPago(app.pasarela, e.pedido);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id).expect(200);
    const r = await refundsDe(e.pedido.id);
    expect(r.map((x) => x.tipo).sort((a, b) => a.localeCompare(b))).toEqual(['DUPLICADO', 'TOTAL']);
    expect(r.every((x) => x.monto === '1250' && x.estado === 'COMPLETADO')).toBe(true);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('REEMBOLSADO');
  });
});
