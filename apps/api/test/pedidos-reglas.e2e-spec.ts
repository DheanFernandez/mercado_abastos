import { randomUUID } from 'node:crypto';
import { calcularSubtotalCentimos } from '@mercado/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearCategoria, crearProducto } from './setup/catalogo.js';
import { sesionDe } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedir,
  stockEnBd,
  type EscenarioPedidos,
  type PedidoRespuesta,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// T045 — reglas de precio y stock a fondo (specs 005+006): el servidor es la única autoridad del precio.

describe('reglas de precio, snapshot y límites del pedido', () => {
  let t: AppPrueba;
  let e: EscenarioPedidos;
  let categoriaId: string;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    e = await escenarioPedidos(t);
    categoriaId = (await crearCategoria(t, e.admin)).id;
  });
  afterAll(async () => {
    await t.cerrar();
  });

  /** Producto nuevo y barato en un puesto (stock holgado salvo que se indique). */
  const nuevoProducto = (puestoId: string, comerciante = e.a, datos: object = {}) =>
    crearProducto(t, comerciante, puestoId, categoriaId, {
      name: `Producto ${randomUUID().slice(0, 6)}`,
      saleMode: 'POR_UNIDAD',
      presentation: 'unidad',
      priceCents: 100,
      stock: '500',
      ...datos,
    });

  it('SC-004 FR-010 precio manipulado se ignora: priceCents, unitPrice y total falsos no cambian el precio ni el total', async () => {
    const p = await nuevoProducto(e.puestoA.id, e.a, { priceCents: 250 });
    const res = await pedir(
      t,
      e.cliente,
      [{ productId: p.id, quantity: '2', priceCents: 1, unitPrice: 1, total: 1, subtotalCents: 1 }],
      { cuerpoExtra: { totalCents: 1, total: 1, priceCents: 1 } },
    ).expect(201);
    const pedido = res.body as PedidoRespuesta;
    expect(pedido.totalCents).toBe(500);
    expect(pedido.subOrders[0]!.items[0]).toMatchObject({
      unitPriceCents: 250,
      subtotalCents: 500,
    });
  });

  it('SC-004 un precio cambiado entre agregar al carrito y confirmar se cobra al vigente', async () => {
    const p = await nuevoProducto(e.puestoA.id, e.a, { priceCents: 100 });
    // El cliente "vio" 1,00 en la tienda; el comerciante sube el precio antes de que confirme.
    await request(t.http)
      .patch(`${API}/me/stalls/${e.puestoA.id}/products/${p.id}`)
      .set(e.a.auth)
      .send({ priceCents: 180 })
      .expect(200);
    const res = await pedir(t, e.cliente, [
      { productId: p.id, quantity: '3', priceCents: 100 },
    ]).expect(201);
    expect((res.body as PedidoRespuesta).totalCents).toBe(540);
  });

  it('FR-015 snapshot fijo: editar nombre y precio del producto después no cambia el pedido ni sus ítems', async () => {
    const p = await nuevoProducto(e.puestoB.id, e.b, { name: 'Camote morado', priceCents: 120 });
    const creado = (await pedir(t, e.cliente, [{ productId: p.id, quantity: '5' }]).expect(201))
      .body as PedidoRespuesta;
    await request(t.http)
      .patch(`${API}/me/stalls/${e.puestoB.id}/products/${p.id}`)
      .set(e.b.auth)
      .send({ name: 'Camote amarillo', priceCents: 999 })
      .expect(200);

    const despues = (
      await request(t.http).get(`${API}/me/orders/${creado.id}`).set(e.cliente.auth).expect(200)
    ).body as PedidoRespuesta;
    expect(despues.totalCents).toBe(600);
    expect(despues.subOrders[0]!.items[0]).toMatchObject({
      name: 'Camote morado',
      unitPriceCents: 120,
      subtotalCents: 600,
    });
    // La vista del comerciante también ve el snapshot.
    const bandeja = await request(t.http)
      .get(`${API}/me/sub-orders/${despues.subOrders[0]!.id}`)
      .set(e.b.auth)
      .expect(200);
    expect(bandeja.body.items[0]).toMatchObject({ name: 'Camote morado', unitPriceCents: 120 });
  });

  it('RB-02 no se confirma más de lo que hay: pedir exactamente el stock funciona y una unidad más → 409 sin cambios', async () => {
    const p = await nuevoProducto(e.puestoA.id, e.a, { stock: '3' });
    const mas = await pedir(t, e.cliente, [{ productId: p.id, quantity: '4' }]).expect(409);
    expect(mas.body.code).toBe('STOCK_INSUFICIENTE');
    expect(mas.body.details.productos[0]).toMatchObject({
      productId: p.id,
      solicitado: '4.000',
      disponible: '3.000',
    });
    expect(Number(await stockEnBd(t, p.id))).toBe(3);

    await pedir(t, e.cliente, [{ productId: p.id, quantity: '3' }]).expect(201);
    expect(Number(await stockEnBd(t, p.id))).toBe(0);
    await pedir(t, e.cliente, [{ productId: p.id, quantity: '1' }]).expect(409);
    expect(Number(await stockEnBd(t, p.id))).toBe(0);
  });

  it('RB-02 por kilo: con 0,5 kg de stock se pueden pedir 0,5 kg pero no 0,75 kg', async () => {
    const p = await nuevoProducto(e.puestoA.id, e.a, {
      saleMode: 'POR_KILO',
      presentation: 'kg',
      stock: '0.500',
    });
    await pedir(t, e.cliente, [{ productId: p.id, quantity: '0.75' }]).expect(409);
    await pedir(t, e.cliente, [{ productId: p.id, quantity: '0.5' }]).expect(201);
    expect(Number(await stockEnBd(t, p.id))).toBe(0);
  });

  it('FR-012 precedencia de errores: 400 (validación) → 409 producto no disponible → 409 stock', async () => {
    const sinStock = await nuevoProducto(e.puestoA.id, e.a, { stock: '1' });
    const inactivo = await nuevoProducto(e.puestoA.id, e.a);
    await request(t.http)
      .put(`${API}/me/stalls/${e.puestoA.id}/products/${inactivo.id}/status`)
      .set(e.a.auth)
      .send({ status: 'INACTIVO' })
      .expect(200);

    // Cantidad inválida + inactivo + sin stock → gana la validación.
    const v = await pedir(t, e.cliente, [
      { productId: sinStock.id, quantity: '9' },
      { productId: inactivo.id, quantity: '1' },
      { productId: e.palta.id, quantity: '0' },
    ]).expect(400);
    expect(v.body.code).toBe('VALIDACION');

    // Sin error de validación: gana "no disponible" sobre "sin stock".
    const nd = await pedir(t, e.cliente, [
      { productId: sinStock.id, quantity: '9' },
      { productId: inactivo.id, quantity: '1' },
    ]).expect(409);
    expect(nd.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'PRODUCTO_NO_DISPONIBLE' },
    });

    // Solo stock.
    const st = await pedir(t, e.cliente, [{ productId: sinStock.id, quantity: '9' }]).expect(409);
    expect(st.body.code).toBe('STOCK_INSUFICIENTE');
  });

  it('FR-010 el subtotal es el mismo en SQL, API y calcularSubtotalCentimos (redondeo a la mitad hacia arriba, mínimo 1)', async () => {
    const casos = [
      { precio: 350, cantidad: '0.250', modo: 'POR_KILO' }, // 87,5 → 88
      { precio: 333, cantidad: '0.750', modo: 'POR_KILO' }, // 249,75 → 250
      { precio: 1, cantidad: '0.250', modo: 'POR_KILO' }, // 0,25 → mínimo 1
      { precio: 199, cantidad: '1.250', modo: 'POR_KILO' }, // 248,75 → 249
      { precio: 275, cantidad: '7', modo: 'POR_UNIDAD' },
    ];
    for (const c of casos) {
      const p = await nuevoProducto(e.puestoA.id, e.a, {
        saleMode: c.modo,
        presentation: c.modo === 'POR_KILO' ? 'kg' : 'unidad',
        priceCents: c.precio,
      });
      const milesimas = Math.round(Number(c.cantidad) * 1000);
      const esperado = calcularSubtotalCentimos(c.precio, milesimas);
      const pedido = (
        await pedir(t, e.cliente, [{ productId: p.id, quantity: c.cantidad }]).expect(201)
      ).body as PedidoRespuesta;
      expect(pedido.subOrders[0]!.items[0]!.subtotalCents, `${c.precio} × ${c.cantidad}`).toBe(
        esperado,
      );
      expect(pedido.totalCents).toBe(esperado);
    }
  });

  it('FR-008 50 líneas se aceptan y 51 se rechazan con 400', async () => {
    const productos = await Promise.all(
      Array.from({ length: 51 }, () => nuevoProducto(e.puestoA.id, e.a, { stock: '10' })),
    );
    const linea = (p: { id: string }) => ({ productId: p.id, quantity: '1' });
    const r51 = await pedir(t, e.cliente, productos.map(linea)).expect(400);
    expect(r51.body.code).toBe('VALIDACION');
    const r50 = await pedir(t, e.cliente, productos.slice(0, 50).map(linea)).expect(201);
    expect((r50.body as PedidoRespuesta).subOrders[0]!.items).toHaveLength(50);
    expect((r50.body as PedidoRespuesta).totalCents).toBe(50 * 100);
  });

  it('FR-008 100 unidades por línea se aceptan y 101 se rechazan con 400', async () => {
    const p = await nuevoProducto(e.puestoA.id, e.a, { stock: '1000' });
    await pedir(t, e.cliente, [{ productId: p.id, quantity: '101' }]).expect(400);
    await pedir(t, e.cliente, [{ productId: p.id, quantity: '100' }]).expect(201);
    expect(Number(await stockEnBd(t, p.id))).toBe(900);
  });

  it('FR-014 un producto de un comerciante suspendido → 409 OPERACION_NO_PERMITIDA y nada se descuenta', async () => {
    const c = await sesionDe(t, 'COMERCIANTE');
    const { puestoDe } = await import('./setup/catalogo.js');
    const puesto = await puestoDe(t, e.admin, c);
    const p = await nuevoProducto(puesto.id, c);
    await t.sql`update users set status = 'SUSPENDIDA' where id = ${c.usuario.id}`;
    const res = await pedir(t, e.cliente, [{ productId: p.id, quantity: '1' }]).expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'PRODUCTO_NO_DISPONIBLE' },
    });
    expect(Number(await stockEnBd(t, p.id))).toBe(500);
  });
});
