import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearProducto } from './setup/catalogo.js';
import { sesionDe } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedir,
  stockEnBd,
  type EscenarioPedidos,
  type PedidoRespuesta,
  DIRECCION_PRUEBA,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// POST /orders (specs 005+006, historia 3): camino principal y errores. Reglas a fondo: pedidos-reglas,
// pedidos-idempotencia y pedidos-concurrencia.

describe('crear pedido por API (H3)', () => {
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

  it('FR-011 FR-010 FR-015 un carrito de 2 puestos crea el pedido con snapshots, total, stock y estado de pago', async () => {
    const res = await pedir(t, e.cliente, [
      { productId: e.platano.id, quantity: '0.250' },
      { productId: e.palta.id, quantity: '3' },
    ]).expect(201);
    const pedido = res.body as PedidoRespuesta;
    expect(pedido).toMatchObject({
      status: 'PENDIENTE',
      totalCents: 688, // 350 × 0,25 = 88 (redondeo) + 200 × 3
      paymentStatus: 'NO_APLICA',
      deliveryMethod: 'RECOJO',
    });
    expect(pedido.subOrders).toHaveLength(2);
    const sa = pedido.subOrders.find((s) => s.stall.stallId === e.puestoA.id)!;
    const sb = pedido.subOrders.find((s) => s.stall.stallId === e.puestoB.id)!;
    expect(sa).toMatchObject({ status: 'PENDIENTE', subtotalCents: 88, reason: null });
    expect(sa.stall).toMatchObject({ code: e.puestoA.code });
    expect(sa.items).toEqual([
      {
        productId: e.platano.id,
        name: 'Plátano de seda',
        saleMode: 'POR_KILO',
        unitPriceCents: 350,
        quantity: '0.250',
        subtotalCents: 88,
      },
    ]);
    expect(sb).toMatchObject({ subtotalCents: 600 });
    expect(pedido).not.toHaveProperty('customerName'); // el cliente no necesita su propio nombre
    expect(await stockEnBd(t, e.platano.id)).toBe('9.750');
    expect(await stockEnBd(t, e.palta.id)).toBe('9.000');
  });

  it('Principio IX sin sesión → 401; COMERCIANTE, ADMIN y REPARTIDOR → 403 y no se crea nada', async () => {
    const antes = await t.sql`select 1 from orders`;
    const cuerpo = {
      items: [{ productId: e.platano.id, quantity: '1' }],
      address: DIRECCION_PRUEBA,
    };
    await request(t.http)
      .post(`${API}/orders`)
      .set('Idempotency-Key', randomUUID())
      .send(cuerpo)
      .expect(401);
    for (const rol of ['COMERCIANTE', 'ADMIN', 'REPARTIDOR'] as const) {
      const s = await sesionDe(t, rol);
      await request(t.http)
        .post(`${API}/orders`)
        .set(s.auth)
        .set('Idempotency-Key', randomUUID())
        .send(cuerpo)
        .expect(403);
    }
    expect(await t.sql`select 1 from orders`).toHaveLength(antes.length);
  });

  it('FR-026 la cabecera Idempotency-Key es obligatoria y debe ser un UUID', async () => {
    const items = [{ productId: e.platano.id, quantity: '1' }];
    const sin = await pedir(t, e.cliente, items, { clave: null }).expect(400);
    expect(sin.body.details.campos).toEqual([
      expect.objectContaining({ campo: 'Idempotency-Key' }),
    ]);
    const mala = await pedir(t, e.cliente, items, { clave: 'no-es-uuid' }).expect(400);
    expect(mala.body.code).toBe('VALIDACION');
  });

  it('FR-008 FR-027 el cuerpo inválido da 400 con el campo: carrito vacío, más de 50 líneas, producto no UUID, cantidad mal formada', async () => {
    const a = DIRECCION_PRUEBA;
    const cuerpos: [unknown, string][] = [
      [{ items: [], address: a }, 'items'],
      [{ address: a }, 'items'],
      [{ items: Array(51).fill({ productId: e.platano.id, quantity: '1' }), address: a }, 'items'],
      [{ items: [{ productId: 'x', quantity: '1' }], address: a }, 'items.0.productId'],
      [{ items: [{ productId: e.platano.id, quantity: 'abc' }], address: a }, 'items.0.quantity'],
      [{ items: [{ productId: e.platano.id, quantity: '0' }], address: a }, 'items.0.quantity'],
      [{ items: [{ productId: e.platano.id }], address: a }, 'items.0.quantity'],
      // Spec 009: la dirección y referencia es obligatoria, de 5 a 200 caracteres.
      [{ items: [{ productId: e.platano.id, quantity: '1' }] }, 'address'],
      [{ items: [{ productId: e.platano.id, quantity: '1' }], address: 'abc' }, 'address'],
      [
        { items: [{ productId: e.platano.id, quantity: '1' }], address: 'x'.repeat(201) },
        'address',
      ],
    ];
    for (const [cuerpo, campo] of cuerpos) {
      const res = await request(t.http)
        .post(`${API}/orders`)
        .set(e.cliente.auth)
        .set('Idempotency-Key', randomUUID())
        .send(cuerpo as object)
        .expect(400);
      expect(res.body.details.campos[0].campo, JSON.stringify(cuerpo).slice(0, 60)).toBe(campo);
    }
  });

  it('FR-008 la cantidad inválida por modo de venta da 400 con el campo (0,1 kg, 0,3 kg, 1,5 unidades, 0)', async () => {
    const casos: [string, string][] = [
      [e.platano.id, '0.1'],
      [e.platano.id, '0.3'],
      [e.palta.id, '1.5'],
      [e.palta.id, '0'],
    ];
    for (const [productId, quantity] of casos) {
      const res = await pedir(t, e.cliente, [{ productId, quantity }]).expect(400);
      expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDACION' });
      expect(res.body.details.campos[0].campo, `${productId} ${quantity}`).toMatch(
        /^items\.0\.quantity$/,
      );
    }
  });

  it('FR-013 sin stock suficiente → 409 STOCK_INSUFICIENTE con la lista de productos y sin cambios', async () => {
    const antesPlatano = await stockEnBd(t, e.platano.id);
    const antesPalta = await stockEnBd(t, e.palta.id);
    const pedidosAntes = (await t.sql`select 1 from orders`).length;
    const res = await pedir(t, e.cliente, [
      { productId: e.platano.id, quantity: '1' },
      { productId: e.palta.id, quantity: '100' },
    ]).expect(409);
    expect(res.body).toMatchObject({ statusCode: 409, code: 'STOCK_INSUFICIENTE' });
    expect(res.body.details.productos).toEqual([
      {
        productId: e.palta.id,
        nombre: 'Palta fuerte',
        solicitado: '100.000',
        disponible: antesPalta,
      },
    ]);
    expect(await stockEnBd(t, e.platano.id)).toBe(antesPlatano);
    expect(await stockEnBd(t, e.palta.id)).toBe(antesPalta);
    expect(await t.sql`select 1 from orders`).toHaveLength(pedidosAntes);
  });

  it('FR-014 un producto inactivo → 409 OPERACION_NO_PERMITIDA con la lista y sin descontar nada', async () => {
    const inactivo = await crearProducto(
      t,
      e.a,
      e.puestoA.id,
      (await categoriaDe(e.platano.id)).id,
      {
        name: 'Fresa inactiva',
      },
    );
    await request(t.http)
      .put(`${API}/me/stalls/${e.puestoA.id}/products/${inactivo.id}/status`)
      .set(e.a.auth)
      .send({ status: 'INACTIVO' })
      .expect(200);
    const antes = await stockEnBd(t, e.platano.id);
    const res = await pedir(t, e.cliente, [
      { productId: e.platano.id, quantity: '1' },
      { productId: inactivo.id, quantity: '1' },
    ]).expect(409);
    expect(res.body).toMatchObject({ code: 'OPERACION_NO_PERMITIDA' });
    expect(res.body.details).toMatchObject({
      regla: 'PRODUCTO_NO_DISPONIBLE',
      productos: [{ productId: inactivo.id }],
    });
    expect(await stockEnBd(t, e.platano.id)).toBe(antes);
  });

  it('FR-014 un producto de un puesto que dejó de estar ACTIVO → 409 OPERACION_NO_PERMITIDA', async () => {
    await request(t.http)
      .put(`${API}/stalls/${e.puestoB.id}/status`)
      .set(e.admin.auth)
      .send({ status: 'SUSPENDIDO', reason: 'Reclamo grave de un cliente' })
      .expect(200);
    const res = await pedir(t, e.cliente, [{ productId: e.palta.id, quantity: '1' }]).expect(409);
    expect(res.body.details.regla).toBe('PRODUCTO_NO_DISPONIBLE');
    await request(t.http)
      .put(`${API}/stalls/${e.puestoB.id}/status`)
      .set(e.admin.auth)
      .send({ status: 'ACTIVO', reason: 'Reclamo aclarado con el puesto' })
      .expect(200);
  });

  // Categoría del producto, leída de la BD para crear otro producto en el mismo puesto.
  async function categoriaDe(productoId: string): Promise<{ id: string }> {
    const [fila] = await t.sql<{ category_id: string }[]>`
      select category_id from products where id = ${productoId}`;
    return { id: fila!.category_id };
  }
});
