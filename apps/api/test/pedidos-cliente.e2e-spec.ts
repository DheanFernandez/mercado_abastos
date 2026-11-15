import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sesionDe } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedidoDeDos,
  pedir,
  stockEnBd,
  subpedidoDe,
  type EscenarioPedidos,
  type PedidoRespuesta,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// "Mis pedidos" y cancelación del cliente (specs 005+006, historia 5).

describe('pedidos del cliente (H5)', () => {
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

  const cancelar = (pedidoId: string, subId: string, c = e.cliente) =>
    request(t.http).post(`${API}/me/orders/${pedidoId}/sub-orders/${subId}/cancel`).set(c.auth);

  it('FR-020 "Mis pedidos" lista solo los del cliente, recientes primero, con estado derivado y paginación por cursor', async () => {
    const otro = await sesionDe(t, 'CLIENTE');
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await pedir(t, e.cliente, [{ productId: e.palta.id, quantity: '1' }]).expect(201);
      ids.push(res.body.id as string);
    }
    await pedir(t, otro, [{ productId: e.palta.id, quantity: '1' }]).expect(201);

    const primera = await request(t.http)
      .get(`${API}/me/orders?limit=2`)
      .set(e.cliente.auth)
      .expect(200);
    expect(primera.body.items).toHaveLength(2);
    expect(primera.body.nextCursor).toEqual(expect.any(String));
    expect(primera.body.items.map((p: PedidoRespuesta) => p.id)).toEqual([ids[2], ids[1]]);
    expect(primera.body.items[0]).toMatchObject({
      status: 'PENDIENTE',
      paymentStatus: 'NO_APLICA',
    });

    const segunda = await request(t.http)
      .get(`${API}/me/orders?limit=2&after=${primera.body.nextCursor}`)
      .set(e.cliente.auth)
      .expect(200);
    expect(segunda.body.items.map((p: PedidoRespuesta) => p.id)).toEqual([ids[0]]);
    expect(segunda.body.nextCursor).toBeNull();

    const ajenos = await request(t.http).get(`${API}/me/orders`).set(otro.auth).expect(200);
    expect(ajenos.body.items).toHaveLength(1);
    await request(t.http)
      .get(`${API}/me/orders?after=cursor-manipulado`)
      .set(e.cliente.auth)
      .expect(400);
  });

  it('FR-020 el detalle muestra el estado de cada puesto', async () => {
    const pedido = await pedidoDeDos(t, e);
    const res = await request(t.http)
      .get(`${API}/me/orders/${pedido.id}`)
      .set(e.cliente.auth)
      .expect(200);
    expect(res.body.id).toBe(pedido.id);
    expect(res.body.subOrders.map((s: { status: string }) => s.status)).toEqual([
      'PENDIENTE',
      'PENDIENTE',
    ]);
    expect(res.body.subOrders.map((s: { stall: { code: string } }) => s.stall.code).sort()).toEqual(
      [e.puestoA.code, e.puestoB.code].sort(),
    );
  });

  it('FR-016 FR-017 cancelar un subpedido PENDIENTE: 200, CANCELADO, stock devuelto y estado derivado', async () => {
    const pedido = await pedidoDeDos(t, e);
    const antesPalta = await stockEnBd(t, e.palta.id);
    const antesPlatano = await stockEnBd(t, e.platano.id);
    const sb = subpedidoDe(pedido, e.puestoB.id);

    const res = await cancelar(pedido.id, sb.id).expect(200);
    const sub = subpedidoDe(res.body as PedidoRespuesta, e.puestoB.id);
    expect(sub.status).toBe('CANCELADO');
    expect(subpedidoDe(res.body as PedidoRespuesta, e.puestoA.id).status).toBe('PENDIENTE');
    expect(res.body.status).toBe('PENDIENTE'); // el único vigente sigue PENDIENTE
    expect(Number(await stockEnBd(t, e.palta.id))).toBe(Number(antesPalta) + 2);
    expect(await stockEnBd(t, e.platano.id)).toBe(antesPlatano);
    const movimientos = await t.sql`select type, reason from stock_movements
      where sub_order_id = ${sb.id} and type = 'DEVOLUCION'`;
    expect(movimientos).toEqual([{ type: 'DEVOLUCION', reason: 'Cancelación del cliente' }]);

    // Cancelar también el otro deja el pedido CANCELADO.
    const sa = subpedidoDe(pedido, e.puestoA.id);
    const final = await cancelar(pedido.id, sa.id).expect(200);
    expect(final.body.status).toBe('CANCELADO');
  });

  it('FR-016 cancelar un subpedido ACEPTADO → 409 TRANSICION_INVALIDA y no cambia nada', async () => {
    const pedido = await pedidoDeDos(t, e);
    const sa = subpedidoDe(pedido, e.puestoA.id);
    await request(t.http).post(`${API}/me/sub-orders/${sa.id}/accept`).set(e.a.auth).expect(200);
    const stock = await stockEnBd(t, e.platano.id);
    const res = await cancelar(pedido.id, sa.id).expect(409);
    expect(res.body).toMatchObject({
      code: 'TRANSICION_INVALIDA',
      details: { estadoActual: 'ACEPTADO', accion: 'CANCELAR' },
    });
    expect(await stockEnBd(t, e.platano.id)).toBe(stock);
  });

  it('RB-01 un pedido ajeno o inexistente → 404 idéntico al ver y al cancelar', async () => {
    const pedido = await pedidoDeDos(t, e);
    const otro = await sesionDe(t, 'CLIENTE');
    const sa = subpedidoDe(pedido, e.puestoA.id);
    const ajeno = await request(t.http)
      .get(`${API}/me/orders/${pedido.id}`)
      .set(otro.auth)
      .expect(404);
    const inexistente = await request(t.http)
      .get(`${API}/me/orders/6f1c1e9e-2f7a-4d3b-9c55-0d5b1f3a7e21`)
      .set(otro.auth)
      .expect(404);
    expect(ajeno.body).toEqual(inexistente.body);
    const cancelarAjeno = await cancelar(pedido.id, sa.id, otro).expect(404);
    expect(cancelarAjeno.body).toEqual(inexistente.body);
    const sub = await t.sql`select status from sub_orders where id = ${sa.id}`;
    expect(sub[0]!.status).toBe('PENDIENTE');
  });

  it('Principio IX solo el CLIENTE usa estas rutas: otros roles 403 y sin sesión 401', async () => {
    await request(t.http).get(`${API}/me/orders`).expect(401);
    for (const rol of ['COMERCIANTE', 'ADMIN', 'REPARTIDOR'] as const) {
      const s = await sesionDe(t, rol);
      await request(t.http).get(`${API}/me/orders`).set(s.auth).expect(403);
    }
  });
});
