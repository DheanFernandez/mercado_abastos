import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sesionDe } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedidoDeDos,
  pedir,
  type EscenarioPedidos,
  type PedidoRespuesta,
  DIRECCION_PRUEBA,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Listado de solo lectura del admin (specs 005+006, historia 6).

describe('pedidos del admin (H6)', () => {
  let t: AppPrueba;
  let e: EscenarioPedidos;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    e = await escenarioPedidos(t);
  });
  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-022 el admin ve los pedidos de varios clientes con el nombre del cliente y pagina por cursor', async () => {
    const otro = await sesionDe(t, 'CLIENTE');
    const p1 = await pedidoDeDos(t, e);
    const p2 = (await pedir(t, otro, [{ productId: e.palta.id, quantity: '1' }]).expect(201))
      .body as PedidoRespuesta;
    const p3 = await pedidoDeDos(t, e);

    const pagina1 = await request(t.http)
      .get(`${API}/orders?limit=2`)
      .set(e.admin.auth)
      .expect(200);
    expect(pagina1.body.items.map((p: PedidoRespuesta) => p.id)).toEqual([p3.id, p2.id]);
    expect(pagina1.body.items[0]).toMatchObject({
      customerName: expect.any(String),
      status: 'PENDIENTE',
    });
    const pagina2 = await request(t.http)
      .get(`${API}/orders?limit=2&after=${pagina1.body.nextCursor}`)
      .set(e.admin.auth)
      .expect(200);
    expect(pagina2.body.items.map((p: PedidoRespuesta) => p.id)).toEqual([p1.id]);
    expect(pagina2.body.nextCursor).toBeNull();
    await request(t.http).get(`${API}/orders?limit=0`).set(e.admin.auth).expect(400);
  });

  it('Principio IX CLIENTE, COMERCIANTE y REPARTIDOR → 403; sin sesión → 401', async () => {
    await request(t.http).get(`${API}/orders`).expect(401);
    for (const s of [e.cliente, e.a, await sesionDe(t, 'REPARTIDOR')]) {
      await request(t.http).get(`${API}/orders`).set(s.auth).expect(403);
    }
  });

  it('FR-022 el admin no puede cambiar pedidos: ninguna ruta de escritura le responde', async () => {
    const pedido = await pedidoDeDos(t, e);
    const sub = pedido.subOrders[0]!;
    const admin = e.admin.auth;
    // Funciones perezosas: cada petición abre y cierra su propio servidor de supertest.
    const intentos: (() => request.Test)[] = [
      () =>
        request(t.http)
          .post(`${API}/orders`)
          .set(admin)
          .set('Idempotency-Key', randomUUID())
          .send({ items: [{ productId: e.palta.id, quantity: '1' }], address: DIRECCION_PRUEBA }),
      () => request(t.http).post(`${API}/me/sub-orders/${sub.id}/accept`).set(admin),
      () =>
        request(t.http)
          .post(`${API}/me/sub-orders/${sub.id}/reject`)
          .set(admin)
          .send({ reason: 'No debería' }),
      () =>
        request(t.http)
          .post(`${API}/me/orders/${pedido.id}/sub-orders/${sub.id}/cancel`)
          .set(admin),
      () => request(t.http).patch(`${API}/orders/${pedido.id}`).set(admin).send({}),
      () => request(t.http).delete(`${API}/orders/${pedido.id}`).set(admin),
    ];
    for (const intento of intentos) {
      const res = await intento();
      expect([403, 404]).toContain(res.status);
    }
    const [fila] = await t.sql`select status from sub_orders where id = ${sub.id}`;
    expect(fila!.status).toBe('PENDIENTE');
  });
});
