import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedidoDeDos,
  stockEnBd,
  subpedidoDe,
  type EscenarioPedidos,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Bandeja y transiciones del comerciante (specs 005+006, historia 4). El aislamiento a fondo está en
// rb01-pedidos.

describe('subpedidos del comerciante (H4)', () => {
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

  const accion = (subId: string, ruta: string, cuerpo?: object, c = e.a) => {
    const r = request(t.http).post(`${API}/me/sub-orders/${subId}/${ruta}`).set(c.auth);
    return cuerpo ? r.send(cuerpo) : r;
  };

  it('FR-021 la bandeja muestra los subpedidos de SU puesto con el nombre del cliente y filtra por estado', async () => {
    const p1 = await pedidoDeDos(t, e);
    const p2 = await pedidoDeDos(t, e);
    await accion(subpedidoDe(p1, e.puestoA.id).id, 'accept').expect(200);

    const todos = await request(t.http).get(`${API}/me/sub-orders`).set(e.a.auth).expect(200);
    const ids = todos.body.items.map((s: { id: string }) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining([subpedidoDe(p1, e.puestoA.id).id, subpedidoDe(p2, e.puestoA.id).id]),
    );
    // Nada del puesto B.
    expect(ids).not.toContain(subpedidoDe(p1, e.puestoB.id).id);
    expect(todos.body.items[0]).toMatchObject({
      stall: { stallId: e.puestoA.id },
      customerName: expect.any(String),
    });
    expect(JSON.stringify(todos.body)).not.toMatch(/email|phone|@mail\.com/);

    const pendientes = await request(t.http)
      .get(`${API}/me/sub-orders?status=PENDIENTE`)
      .set(e.a.auth)
      .expect(200);
    expect(pendientes.body.items.every((s: { status: string }) => s.status === 'PENDIENTE')).toBe(
      true,
    );
    const aceptados = await request(t.http)
      .get(`${API}/me/sub-orders?status=ACEPTADO&stallId=${e.puestoA.id}`)
      .set(e.a.auth)
      .expect(200);
    expect(aceptados.body.items.map((s: { id: string }) => s.id)).toEqual([
      subpedidoDe(p1, e.puestoA.id).id,
    ]);
    await request(t.http).get(`${API}/me/sub-orders?status=NOEXISTE`).set(e.a.auth).expect(400);
  });

  it('FR-016 aceptar → marcar listo → entregar, en orden', async () => {
    const pedido = await pedidoDeDos(t, e);
    const sub = subpedidoDe(pedido, e.puestoA.id);
    expect((await accion(sub.id, 'accept').expect(200)).body.status).toBe('ACEPTADO');
    expect((await accion(sub.id, 'ready').expect(200)).body.status).toBe('LISTO');
    const entregado = await accion(sub.id, 'deliver').expect(200);
    expect(entregado.body).toMatchObject({ id: sub.id, status: 'ENTREGADO' });
    const detalle = await request(t.http)
      .get(`${API}/me/sub-orders/${sub.id}`)
      .set(e.a.auth)
      .expect(200);
    expect(detalle.body.items).toHaveLength(1);
    expect(detalle.body.customerName).toEqual(expect.any(String));
  });

  it('FR-017 rechazar con motivo: RECHAZADO, motivo visible, stock devuelto', async () => {
    const pedido = await pedidoDeDos(t, e);
    const sub = subpedidoDe(pedido, e.puestoA.id);
    const antes = await stockEnBd(t, e.platano.id);
    const res = await accion(sub.id, 'reject', { reason: '  Sin producto fresco hoy  ' }).expect(
      200,
    );
    expect(res.body).toMatchObject({ status: 'RECHAZADO', reason: 'Sin producto fresco hoy' });
    expect(Number(await stockEnBd(t, e.platano.id))).toBeCloseTo(Number(antes) + 0.5, 3);
  });

  it('FR-016 rechazar sin motivo o con un motivo corto → 400 con el campo y no cambia nada', async () => {
    const pedido = await pedidoDeDos(t, e);
    const sub = subpedidoDe(pedido, e.puestoA.id);
    for (const cuerpo of [{}, { reason: '' }, { reason: 'no' }]) {
      const res = await accion(sub.id, 'reject', cuerpo).expect(400);
      expect(res.body.details.campos[0].campo).toBe('reason');
    }
    const [fila] = await t.sql`select status from sub_orders where id = ${sub.id}`;
    expect(fila!.status).toBe('PENDIENTE');
  });

  it('FR-019 una transición inválida → 409 TRANSICION_INVALIDA con el estado y la acción', async () => {
    const pedido = await pedidoDeDos(t, e);
    const sub = subpedidoDe(pedido, e.puestoA.id);
    const res = await accion(sub.id, 'deliver').expect(409);
    expect(res.body).toMatchObject({
      statusCode: 409,
      code: 'TRANSICION_INVALIDA',
      details: { estadoActual: 'PENDIENTE', accion: 'ENTREGAR' },
    });
    await accion(sub.id, 'accept').expect(200);
    // Spec 008: rechazar también es posible desde ACEPTADO; un RECHAZADO es final.
    await accion(sub.id, 'reject', { reason: 'Ya no lo tengo' }).expect(200);
    await accion(sub.id, 'accept').expect(409);
  });

  it('Principio IX otros roles → 403 y sin sesión → 401', async () => {
    await request(t.http).get(`${API}/me/sub-orders`).expect(401);
    await request(t.http).get(`${API}/me/sub-orders`).set(e.cliente.auth).expect(403);
    await request(t.http).get(`${API}/me/sub-orders`).set(e.admin.auth).expect(403);
  });
});
