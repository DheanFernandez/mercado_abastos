import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API } from './setup/mercado.js';
import { crearAppConPago, pagarPedidoApi, type AppConPago } from './setup/pagos.js';
import { escenarioPedidos, pedir } from './setup/pedidos.js';

// Spec 011, FR-025: con el pago habilitado, cotizar.subtotal es el de los puestos del pedido creado y
// cotizar.total = subtotal + envío = total del pedido = monto que se envía a la preferencia de Mercado Pago.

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

describe('cotizar frente al pedido y a la preferencia de pago (FR-025)', () => {
  it('FR-025 cotizar.total == subtotal + envío == total del pedido == suma de la preferencia de MP', async () => {
    const e = await escenarioPedidos(app.t);
    const items = [
      { productId: e.platano.id, quantity: '0.750' },
      { productId: e.palta.id, quantity: '3' },
    ];
    const cot = await request(app.t.http)
      .post(`${API}/orders/cotizar`)
      .set(e.cliente.auth)
      .send({ items })
      .expect(200);
    expect(cot.body.shippingCents).toBe(500);
    expect(cot.body.totalCents).toBe(cot.body.subtotalCents + cot.body.shippingCents);

    const creado = await pedir(app.t, e.cliente, items).expect(201);
    expect(creado.body.totalCents).toBe(cot.body.totalCents);
    expect(creado.body.shippingCents).toBe(cot.body.shippingCents);

    await pagarPedidoApi(app.t, e.cliente, creado.body.id).expect(200);
    const { datos } = app.pasarela.preferencias[0]!;
    expect(datos.items.reduce((s, i) => s + i.precioCents, 0)).toBe(cot.body.totalCents);
  });
});
