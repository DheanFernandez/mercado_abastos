import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sesionDe } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import {
  crearAppConPago,
  enviarWebhook,
  escenarioConPedido,
  firmarWebhook,
  MP_ENV,
  pagarPedidoApi,
  programarPago,
  SECRETO_WEBHOOK,
  verificarPagoApi,
  type AppConPago,
} from './setup/pagos.js';
import { REDIS_CAIDO_URL } from './setup/test-app.js';

// Spec 008: límites de peticiones (FR-017), aislamiento RB-01 (404 idéntico) y secretos fuera de respuestas,
// auditoría y logs (FR-017).

describe('límites por usuario (FR-017)', () => {
  let app: AppConPago;
  beforeAll(async () => {
    app = await crearAppConPago({ env: { PAGOS_RL_USUARIO: '3/60' } });
  });
  afterAll(async () => {
    await app.t.cerrar();
  });
  beforeEach(async () => {
    await app.t.limpiar();
    app.pasarela.reiniciar();
  });

  it('FR-017 pagar: la 4.ª petición del mismo usuario en la ventana responde 429 con Retry-After', async () => {
    const e = await escenarioConPedido(app.t);
    const estados: number[] = [];
    let retry: string | undefined;
    for (let i = 0; i < 5; i++) {
      const r = await pagarPedidoApi(app.t, e.cliente, e.pedido.id);
      estados.push(r.status);
      if (r.status === 429) retry = r.headers['retry-after'] as string | undefined;
    }
    expect(estados).toEqual([200, 200, 200, 429, 429]);
    expect(Number(retry)).toBeGreaterThan(0);
  });

  it('FR-017 verificar pago tiene su propio contador por usuario; otro usuario no se ve afectado', async () => {
    const e = await escenarioConPedido(app.t);
    const estados: number[] = [];
    for (let i = 0; i < 4; i++)
      estados.push((await verificarPagoApi(app.t, e.cliente, e.pedido.id)).status);
    expect(estados).toEqual([200, 200, 200, 429]);
    // Otro cliente (su propio pedido) sigue pudiendo verificar.
    const otro = await escenarioConPedido(app.t);
    expect((await verificarPagoApi(app.t, otro.cliente, otro.pedido.id)).status).toBe(200);
  });
});

describe('sin Redis los límites se desactivan y el pago sigue funcionando (principio V)', () => {
  it('FR-017 con Redis caído se puede pagar, verificar y recibir el webhook', async () => {
    const app = await crearAppConPago({ redisCaido: true });
    try {
      expect(REDIS_CAIDO_URL).toContain('127.0.0.1:1');
      await app.t.limpiar().catch(() => undefined);
      const e = await escenarioConPedido(app.t);
      expect((await pagarPedidoApi(app.t, e.cliente, e.pedido.id)).status).toBe(200);
      const pago = programarPago(app.pasarela, e.pedido);
      expect((await enviarWebhook(app.t, firmarWebhook(pago.id))).status).toBe(200);
      expect((await verificarPagoApi(app.t, e.cliente, e.pedido.id)).body.estadoPago).toBe(
        'PAGADO',
      );
    } finally {
      await app.t.cerrar();
    }
  });
});

describe('aislamiento y secretos (RB-01, FR-017)', () => {
  let app: AppConPago;
  beforeAll(async () => {
    app = await crearAppConPago({ capturarLogs: true });
  });
  afterAll(async () => {
    await app.t.cerrar();
  });
  beforeEach(async () => {
    await app.t.limpiar();
    app.pasarela.reiniciar();
  });

  it('RB-01 pagar, verificar, ver el pago y cancelar un pedido ajeno, inexistente o con id no UUID responden el MISMO 404', async () => {
    const e = await escenarioConPedido(app.t);
    const intruso = await sesionDe(app.t, 'CLIENTE');
    const llamadas = (id: string) => [
      request(app.t.http).post(`${API}/orders/${id}/pagar`).set(intruso.auth),
      request(app.t.http).post(`${API}/orders/${id}/verificar-pago`).set(intruso.auth),
      request(app.t.http).get(`${API}/orders/${id}/pago`).set(intruso.auth),
      request(app.t.http).post(`${API}/orders/${id}/cancelar`).set(intruso.auth),
    ];
    const ajeno = await Promise.all(llamadas(e.pedido.id));
    const inexistente = await Promise.all(llamadas(randomUUID()));
    const noUuid = await Promise.all(llamadas('no-es-uuid'));
    ajeno.forEach((r, i) => {
      expect(r.status, `operación ${i}`).toBe(404);
      expect(r.body, `operación ${i}`).toEqual(inexistente[i]!.body);
      expect(r.body, `operación ${i}`).toEqual(noUuid[i]!.body);
    });
    // Nada cambió ni se consultó al proveedor por un pedido ajeno.
    expect(app.pasarela.preferencias).toHaveLength(0);
    expect(app.pasarela.llamadasReembolso).toHaveLength(0);
    const [o] = await app.t.sql<
      { s: string }[]
    >`select payment_status as s from orders where id = ${e.pedido.id}`;
    expect(o!.s).toBe('PENDIENTE_PAGO');
  });

  it('FR-017 el token de acceso y el secreto del webhook no salen en respuestas, auditoría ni logs', async () => {
    const e = await escenarioConPedido(app.t);
    const respuestas: string[] = [];
    const guardar = (r: { text: string }) => respuestas.push(r.text);
    guardar(await pagarPedidoApi(app.t, e.cliente, e.pedido.id));
    const pago = programarPago(app.pasarela, e.pedido);
    guardar(await enviarWebhook(app.t, firmarWebhook(pago.id)));
    guardar(await enviarWebhook(app.t, firmarWebhook(pago.id, { secreto: 'otro' })));
    guardar(await verificarPagoApi(app.t, e.cliente, e.pedido.id));
    app.pasarela.fallar('obtenerPago', 1);
    guardar(await enviarWebhook(app.t, firmarWebhook(pago.id)));

    const auditoria = JSON.stringify(
      await app.t
        .sql`select action, details from audit_log where action like 'PAGO_%' or action like 'REEMBOLSO_%' or action = 'WEBHOOK_FIRMA_INVALIDA'`,
    );
    const todo = [...respuestas, auditoria, ...app.t.logs].join('\n');
    for (const secreto of [MP_ENV.MP_ACCESS_TOKEN, SECRETO_WEBHOOK, 'v1=']) {
      expect(todo, secreto).not.toContain(secreto);
    }
    // No se guarda ningún dato del pagador ni de tarjeta en las tablas de pago.
    const columnas = await app.t.sql<{ column_name: string }[]>`
      select column_name from information_schema.columns where table_name in ('payments', 'refunds', 'webhook_events')`;
    expect(
      columnas.map((c) => c.column_name).filter((c) => /card|tarjeta|payer|email|dni/i.test(c)),
    ).toEqual([]);
  });

  it('FR-017 el webhook y los avisos inválidos no exigen ni exponen sesión: público, sin cookies ni Authorization', async () => {
    const r = await enviarWebhook(app.t, firmarWebhook('1', { secreto: 'mal' }));
    expect(r.status).toBe(401);
    expect(r.headers['set-cookie']).toBeUndefined();
  });
});
