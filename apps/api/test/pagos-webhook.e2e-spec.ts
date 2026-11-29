import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { desdeIp } from './setup/ip.js';
import { API } from './setup/mercado.js';
import {
  crearAppConPago,
  enviarWebhook,
  escenarioConPedido,
  estadoPagoEnBd,
  firmarWebhook,
  nuevoMpId,
  programarPago,
  verificarPagoApi,
  type AppConPago,
} from './setup/pagos.js';
import { sesionDe } from './setup/fixtures.js';

// Spec 008: webhook firmado e idempotente y "verificar pago" (el fallback sin webhook).

let app: AppConPago;
beforeAll(async () => {
  app = await crearAppConPago();
});
afterAll(async () => {
  await app.t.cerrar();
});
beforeEach(async () => {
  await app.t.limpiar();
  await app.t.sql`truncate webhook_events, payments, refunds cascade`;
  app.pasarela.reiniciar();
  // Hora de la BD (el reloj de Docker puede diferir del del anfitrión).
  desde = (await app.t.sql<{ t: Date }[]>`select clock_timestamp() as t`)[0]!.t;
});

// audit_log es de solo inserción (no se vacía): cada prueba solo mira lo escrito desde que empezó.
let desde = new Date();
const auditoria = (accion: string) =>
  app.t.sql<{ details: Record<string, unknown> }[]>`
    select details from audit_log where action = ${accion} and occurred_at >= ${desde} order by occurred_at`;

describe('webhook: firma (FR-006)', () => {
  it('SC-006 firma inválida (secreto, ts, request-id, sin cabeceras) → 401 FIRMA_WEBHOOK_INVALIDA sin efectos', async () => {
    const e = await escenarioConPedido(app.t);
    const pago = programarPago(app.pasarela, e.pedido);
    const casos = [
      firmarWebhook(pago.id, { secreto: 'otro-secreto' }),
      {
        ...firmarWebhook(pago.id),
        headers: { ...firmarWebhook(pago.id).headers, 'x-request-id': 'otro' },
      },
      firmarWebhook(pago.id, { manifiestoDataId: '999' }),
      firmarWebhook(pago.id, { ts: Date.now() - 30 * 60_000 }),
      { query: { 'data.id': pago.id, type: 'payment' }, headers: {} },
    ];
    for (const w of casos) {
      const r = await enviarWebhook(app.t, w);
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('FIRMA_WEBHOOK_INVALIDA');
    }
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PENDIENTE_PAGO');
    expect(await app.t.sql`select 1 from payments`).toHaveLength(0);
    expect(await app.t.sql`select 1 from webhook_events`).toHaveLength(0);
    const filas = await auditoria('WEBHOOK_FIRMA_INVALIDA');
    expect(filas.length).toBe(casos.length);
    expect(JSON.stringify(filas)).not.toContain('v1=');
  });

  it('FR-006 el webhook no exige sesión (público) y el cuerpo falso no se usa como verdad', async () => {
    const e = await escenarioConPedido(app.t);
    // El proveedor dice "rejected" aunque el cuerpo de la notificación afirme "approved".
    const pago = programarPago(app.pasarela, e.pedido, { status: 'rejected' });
    const r = await enviarWebhook(app.t, firmarWebhook(pago.id), {
      status: 'approved',
      data: { id: pago.id },
    });
    expect(r.status).toBe(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('RECHAZADO_PAGO');
  });
});

describe('webhook: aplicar pagos (FR-007, FR-008)', () => {
  it('SC-002 aprobado → PAGADO; el mismo aviso repetido no cambia nada', async () => {
    const e = await escenarioConPedido(app.t);
    const pago = programarPago(app.pasarela, e.pedido);
    const w = firmarWebhook(pago.id);
    const r1 = await enviarWebhook(app.t, w);
    expect(r1.status).toBe(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
    const r2 = await enviarWebhook(app.t, w);
    expect(r2.status).toBe(200);
    expect(r2.body.estado).toBe('REPETIDO');
    // Otro aviso (otro request-id) del mismo pago: tampoco cambia nada.
    const r3 = await enviarWebhook(app.t, firmarWebhook(pago.id));
    expect(r3.status).toBe(200);
    expect(await app.t.sql`select 1 from webhook_events`).toHaveLength(2);
    expect(await app.t.sql`select 1 from payments`).toHaveLength(1);
    expect((await auditoria('PAGO_APROBADO')).length).toBe(1);
  });

  it('FR-007 monto o moneda incorrectos: no se marca pagado y se audita la incidencia', async () => {
    const e = await escenarioConPedido(app.t);
    const bajo = programarPago(app.pasarela, e.pedido, { montoCents: 100 });
    expect((await enviarWebhook(app.t, firmarWebhook(bajo.id))).status).toBe(200);
    const dolares = programarPago(app.pasarela, e.pedido, { moneda: 'USD' });
    expect((await enviarWebhook(app.t, firmarWebhook(dolares.id))).status).toBe(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PENDIENTE_PAGO');
    const incidencias = await auditoria('PAGO_INCIDENCIA');
    expect(
      incidencias.map((i) => String(i.details.motivo)).sort((a, b) => a.localeCompare(b)),
    ).toEqual(['MONEDA', 'MONTO']);
    expect(incidencias.find((i) => i.details.motivo === 'MONTO')!.details).toMatchObject({
      esperadoCents: 1250,
      recibidoCents: 100,
    });
  });

  it('FR-007 un pago cuya referencia no es un pedido existente es una incidencia sin efectos', async () => {
    const sinPedido = app.pasarela.registrarPago({
      id: nuevoMpId(),
      referenciaExterna: randomUUID(),
      montoCents: 100,
    });
    const rareza = app.pasarela.registrarPago({
      id: nuevoMpId(),
      referenciaExterna: 'no-es-un-pedido',
      montoCents: 100,
    });
    for (const pago of [sinPedido, rareza]) {
      expect((await enviarWebhook(app.t, firmarWebhook(pago.id))).status).toBe(200);
    }
    expect((await auditoria('PAGO_INCIDENCIA')).map((i) => i.details.motivo)).toEqual([
      'REFERENCIA',
      'REFERENCIA',
    ]);
    expect(await app.t.sql`select 1 from payments`).toHaveLength(0);
  });

  it('un aviso de otro tipo se ignora con 200', async () => {
    const e = await escenarioConPedido(app.t);
    const pago = programarPago(app.pasarela, e.pedido);
    const r = await enviarWebhook(app.t, firmarWebhook(pago.id, { tipo: 'merchant_order' }));
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('IGNORADO');
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PENDIENTE_PAGO');
  });

  it('FR-018 proveedor caído: 502, el evento queda sin procesar y el reintento de Mercado Pago lo aplica', async () => {
    const e = await escenarioConPedido(app.t);
    const pago = programarPago(app.pasarela, e.pedido);
    const w = firmarWebhook(pago.id);
    app.pasarela.fallar('obtenerPago', 1);
    const mal = await enviarWebhook(app.t, w);
    expect(mal.status).toBe(502);
    const [ev] = await app.t.sql<
      { processed_at: string | null }[]
    >`select processed_at from webhook_events`;
    expect(ev!.processed_at).toBeNull();
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PENDIENTE_PAGO');
    const bien = await enviarWebhook(app.t, w);
    expect(bien.status).toBe(200);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
  });

  it('FR-009 un segundo pago aprobado en un pedido pagado se reembolsa por completo', async () => {
    const e = await escenarioConPedido(app.t);
    const uno = programarPago(app.pasarela, e.pedido);
    const dos = programarPago(app.pasarela, e.pedido);
    await enviarWebhook(app.t, firmarWebhook(uno.id));
    await enviarWebhook(app.t, firmarWebhook(dos.id));
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PAGADO');
    const reembolsos = [...app.pasarela.reembolsos.values()];
    expect(reembolsos).toHaveLength(1);
    expect(reembolsos[0]).toMatchObject({ mpPaymentId: dos.id, montoCents: 1250 });
    const [r] = await app.t.sql<
      { status: string; type: string }[]
    >`select status, type from refunds`;
    expect(r).toEqual({ status: 'COMPLETADO', type: 'DUPLICADO' });
  });

  it('un aviso IPN/merchant_order sin firma se ignora con 200 y sin efectos; el de payment sin firma sigue siendo 401', async () => {
    const e = await escenarioConPedido(app.t);
    const pago = programarPago(app.pasarela, e.pedido);
    const ipn = await enviarWebhook(app.t, {
      query: { topic: 'merchant_order', id: '123' },
      headers: {},
    });
    expect(ipn.status).toBe(200);
    expect(ipn.body.estado).toBe('IGNORADO');
    const sinFirma = await enviarWebhook(app.t, {
      query: { topic: 'payment', id: pago.id },
      headers: {},
    });
    expect(sinFirma.status).toBe(401);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PENDIENTE_PAGO');
  });

  it('el webhook responde 429 al superar el límite por IP', async () => {
    const t = await crearAppConPago({ env: { PAGOS_RL_WEBHOOK: '3/60' } });
    try {
      const w = () => firmarWebhook('1', { secreto: 'mal' });
      const estados: number[] = [];
      for (let i = 0; i < 5; i++) {
        estados.push((await enviarWebhook(t.t, w()).set(desdeIp('203.0.113.9'))).status);
      }
      expect(estados.slice(0, 3)).toEqual([401, 401, 401]);
      expect(estados.slice(3)).toEqual([429, 429]);
    } finally {
      await t.t.cerrar();
    }
  });
});

describe('POST /orders/:id/verificar-pago (FR-010, SC-001)', () => {
  it('SC-001 el pedido queda PAGADO sin que llegue el webhook', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido);
    const r = await verificarPagoApi(app.t, e.cliente, e.pedido.id);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ estadoPago: 'PAGADO', pagado: true, pagoEnProceso: false });
  });

  it('sin pagos en el proveedor el estado no cambia; un pago en proceso se informa', async () => {
    const e = await escenarioConPedido(app.t);
    expect((await verificarPagoApi(app.t, e.cliente, e.pedido.id)).body).toEqual({
      estadoPago: 'PENDIENTE_PAGO',
      pagado: false,
      pagoEnProceso: false,
    });
    programarPago(app.pasarela, e.pedido, { status: 'in_process' });
    expect((await verificarPagoApi(app.t, e.cliente, e.pedido.id)).body).toEqual({
      estadoPago: 'PENDIENTE_PAGO',
      pagado: false,
      pagoEnProceso: true,
    });
  });

  it('un rechazo y luego un pago aprobado: verificar los aplica en orden y deja PAGADO', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido, { status: 'rejected' });
    programarPago(app.pasarela, e.pedido, { status: 'approved' });
    const r = await verificarPagoApi(app.t, e.cliente, e.pedido.id);
    expect(r.body.estadoPago).toBe('PAGADO');
  });

  it('llamarlo dos veces es inocuo (una sola aplicación)', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id);
    await verificarPagoApi(app.t, e.cliente, e.pedido.id);
    expect(await app.t.sql`select 1 from payments`).toHaveLength(1);
    expect((await auditoria('PAGO_APROBADO')).length).toBe(1);
  });

  it('RB-01 un pedido ajeno o inexistente responde 404 y no consulta al proveedor', async () => {
    const e = await escenarioConPedido(app.t);
    programarPago(app.pasarela, e.pedido);
    const otro = await sesionDe(app.t, 'CLIENTE');
    const ajeno = await verificarPagoApi(app.t, otro, e.pedido.id);
    const inexistente = await verificarPagoApi(app.t, otro, randomUUID());
    expect(ajeno.status).toBe(404);
    expect(ajeno.body).toEqual(inexistente.body);
    expect(await estadoPagoEnBd(app.t, e.pedido.id)).toBe('PENDIENTE_PAGO');
  });

  it('FR-018 proveedor caído → 502 PAGO_PROVEEDOR_NO_DISPONIBLE', async () => {
    const e = await escenarioConPedido(app.t);
    app.pasarela.fallar('buscarPagosPorReferencia', 1);
    const r = await verificarPagoApi(app.t, e.cliente, e.pedido.id);
    expect(r.status).toBe(502);
    expect(r.body.code).toBe('PAGO_PROVEEDOR_NO_DISPONIBLE');
  });

  it('solo el rol CLIENTE verifica', async () => {
    const e = await escenarioConPedido(app.t);
    const r = await request(app.t.http)
      .post(`${API}/orders/${e.pedido.id}/verificar-pago`)
      .set(e.a.auth);
    expect(r.status).toBe(403);
  });
});
