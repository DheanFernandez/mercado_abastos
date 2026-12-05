import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedir,
  stockEnBd,
  type EscenarioPedidos,
  type PedidoRespuesta,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Spec 011: POST /orders/cotizar y búsqueda del admin por código de pedido.

describe('cotizar y buscar por código (spec 011)', () => {
  let t: AppPrueba;
  let e: EscenarioPedidos;

  const cotizar = (items: object[], quien = e.cliente) =>
    request(t.http).post(`${API}/orders/cotizar`).set(quien.auth).send({ items });

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    e = await escenarioPedidos(t);
  });
  afterAll(async () => {
    await t.cerrar();
  });

  it('B5 el total cotizado coincide con el del pedido creado y el stock no cambia', async () => {
    const items = [
      { productId: e.platano.id, quantity: '0.500' },
      { productId: e.palta.id, quantity: '3' },
    ];
    const antes = await stockEnBd(t, e.platano.id);
    const cot = await cotizar(items).expect(200);
    expect(await stockEnBd(t, e.platano.id)).toBe(antes);
    expect(cot.body.stalls).toHaveLength(2);
    const pedido = (await pedir(t, e.cliente, items).expect(201)).body as PedidoRespuesta & {
      code: string;
      totalCents: number;
    };
    // El pedido nace sin envío (se fija al pagar, ENVIO_TARIFA_FIJA): el subtotal cotizado es el del pedido
    // creado y el total cotizado es ese subtotal más el envío que se cobrará.
    expect(cot.body.subtotalCents).toBe(pedido.totalCents);
    expect(cot.body.totalCents).toBe(pedido.totalCents + cot.body.shippingCents);
    expect(pedido.code).toMatch(/^AYM-[2-9A-HJKMNP-TV-Z]{6}$/);
  });

  it('un producto inexistente o con stock insuficiente responde igual que crear el pedido', async () => {
    const fantasma = [{ productId: '00000000-0000-4000-8000-000000000000', quantity: '1' }];
    const cotFantasma = await cotizar(fantasma);
    const realFantasma = await pedir(t, e.cliente, fantasma);
    expect(cotFantasma.status).toBe(realFantasma.status);
    expect(cotFantasma.body.code ?? cotFantasma.body.error).toEqual(
      realFantasma.body.code ?? realFantasma.body.error,
    );
    const demasiado = await cotizar([{ productId: e.palta.id, quantity: '9999' }]);
    const real = await pedir(t, e.cliente, [{ productId: e.palta.id, quantity: '9999' }]);
    expect(demasiado.status).toBe(real.status);
  });

  it('sin sesión 401 y con rol distinto de CLIENTE 403', async () => {
    await request(t.http)
      .post(`${API}/orders/cotizar`)
      .send({ items: [{ productId: e.palta.id, quantity: '1' }] })
      .expect(401);
    await cotizar([{ productId: e.palta.id, quantity: '1' }], e.a).expect(403);
  });

  it('el admin busca por código exacto, parcial y en minúsculas; el CLIENTE recibe 403', async () => {
    const pedido = (
      await pedir(t, e.cliente, [{ productId: e.palta.id, quantity: '1' }]).expect(201)
    ).body as PedidoRespuesta & { code: string };
    const cuerpo = pedido.code.slice(4);
    for (const q of [pedido.code, pedido.code.toLowerCase(), cuerpo.slice(0, 3)]) {
      const res = await request(t.http)
        .get(`${API}/orders?code=${encodeURIComponent(q)}`)
        .set(e.admin.auth)
        .expect(200);
      expect(
        res.body.items.map((p: PedidoRespuesta) => p.id),
        q,
      ).toContain(pedido.id);
    }
    await request(t.http)
      .get(`${API}/orders?code=${encodeURIComponent(pedido.code)}`)
      .set(e.cliente.auth)
      .expect(403);
  });
});
