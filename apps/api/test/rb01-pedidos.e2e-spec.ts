import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sesionDe } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedidoDeDos,
  stockEnBd,
  subpedidoDe,
  type EscenarioPedidos,
  type PedidoRespuesta,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// T047 — RB-01: nadie ve ni opera pedidos o subpedidos ajenos, y la respuesta NO delata si existen:
// 404 idéntico (código, cuerpo y cabeceras) al de un id inexistente o mal formado (decisión del usuario,
// desviación documentada del principio IX).

const CABECERAS_VARIABLES = new Set([
  'date',
  'etag',
  'content-length',
  'x-request-id',
  'keep-alive',
]);

interface Respuesta {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}
const huella = (r: Respuesta) => ({
  status: r.status,
  body: r.body,
  headers: Object.fromEntries(
    Object.entries(r.headers).filter(([k]) => !CABECERAS_VARIABLES.has(k.toLowerCase())),
  ),
});

describe('RB-01 aislamiento de pedidos y subpedidos', () => {
  let t: AppPrueba;
  let e: EscenarioPedidos;
  let pedido: PedidoRespuesta;
  let subA: string;
  let subB: string;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    e = await escenarioPedidos(t);
  });
  afterAll(async () => {
    await t.cerrar();
  });

  // Cada prueba parte de un pedido nuevo (las acciones cambian estados).
  async function nuevoPedido() {
    // Stock holgado: la matriz crea muchos pedidos y aquí no se prueba el agotamiento.
    await t.sql`update products set stock = 1000 where id in (${e.platano.id}, ${e.palta.id})`;
    pedido = await pedidoDeDos(t, e);
    subA = subpedidoDe(pedido, e.puestoA.id).id;
    subB = subpedidoDe(pedido, e.puestoB.id).id;
  }

  const OPERACIONES = [
    { nombre: 'ver', metodo: 'get', ruta: '', cuerpo: undefined },
    { nombre: 'aceptar', metodo: 'post', ruta: '/accept', cuerpo: undefined },
    {
      nombre: 'rechazar',
      metodo: 'post',
      ruta: '/reject',
      cuerpo: { reason: 'Sin existencias hoy' },
    },
    { nombre: 'marcar listo', metodo: 'post', ruta: '/ready', cuerpo: undefined },
    { nombre: 'entregar', metodo: 'post', ruta: '/deliver', cuerpo: undefined },
  ] as const;

  const comoComerciante = async (
    c: typeof e.a,
    subId: string,
    op: (typeof OPERACIONES)[number],
  ): Promise<Respuesta> => {
    const r = request(t.http)[op.metodo](`${API}/me/sub-orders/${subId}${op.ruta}`).set(c.auth);
    const res = op.cuerpo ? await r.send(op.cuerpo) : await r;
    return { status: res.status, body: res.body, headers: res.headers as Record<string, string> };
  };

  for (const op of OPERACIONES) {
    it(`RB-01 SC-005 el comerciante A no puede ${op.nombre} un subpedido de B: 404 idéntico al de un id inexistente y al de un id no UUID, sin cambiar estado ni stock`, async () => {
      await nuevoPedido();
      const stockAntes = {
        palta: await stockEnBd(t, e.palta.id),
        platano: await stockEnBd(t, e.platano.id),
      };

      const ajeno = await comoComerciante(e.a, subB, op);
      const inexistente = await comoComerciante(e.a, randomUUID(), op);
      const noUuid = await comoComerciante(e.a, 'no-es-un-uuid', op);

      expect(ajeno.status).toBe(404);
      expect(ajeno.body).toMatchObject({ statusCode: 404, code: 'NO_ENCONTRADO' });
      expect(huella(ajeno)).toEqual(huella(inexistente));
      expect(huella(ajeno)).toEqual(huella(noUuid));

      // Nada cambió: ni el subpedido de B, ni el stock.
      const [b] = await t.sql<
        { status: string }[]
      >`select status from sub_orders where id = ${subB}`;
      expect(b!.status).toBe('PENDIENTE');
      expect(await stockEnBd(t, e.palta.id)).toBe(stockAntes.palta);
      expect(await stockEnBd(t, e.platano.id)).toBe(stockAntes.platano);
    });
  }

  it('RB-01 el comerciante A sí opera el suyo: el 404 depende de la propiedad, no de la ruta', async () => {
    await nuevoPedido();
    await comoComerciante(e.a, subA, OPERACIONES[1]).then((r) => expect(r.status).toBe(200));
  });

  it('RB-01 la bandeja de A no incluye subpedidos de B y un stallId ajeno devuelve lista vacía', async () => {
    await nuevoPedido();
    const bandeja = await request(t.http).get(`${API}/me/sub-orders`).set(e.a.auth).expect(200);
    const ids = bandeja.body.items.map((s: { id: string }) => s.id);
    expect(ids).toContain(subA);
    expect(ids).not.toContain(subB);

    const ajeno = await request(t.http)
      .get(`${API}/me/sub-orders?stallId=${e.puestoB.id}`)
      .set(e.a.auth)
      .expect(200);
    expect(ajeno.body.items).toEqual([]);
  });

  it('RB-01 un comerciante al que se le quita el puesto deja de ver sus subpedidos en la siguiente petición', async () => {
    const c = await sesionDe(t, 'COMERCIANTE');
    const { puestoDe, crearCategoria, crearProducto } = await import('./setup/catalogo.js');
    const puesto = await puestoDe(t, e.admin, c);
    const cat = await crearCategoria(t, e.admin);
    const prod = await crearProducto(t, c, puesto.id, cat.id, {
      saleMode: 'POR_UNIDAD',
      presentation: 'unidad',
      stock: '20',
    });
    const creado = await request(t.http)
      .post(`${API}/orders`)
      .set(e.cliente.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ items: [{ productId: prod.id, quantity: '2' }] })
      .expect(201);
    const sub = (creado.body as PedidoRespuesta).subOrders[0]!.id;

    await request(t.http).get(`${API}/me/sub-orders/${sub}`).set(c.auth).expect(200);
    await request(t.http)
      .put(`${API}/stalls/${puesto.id}/merchant`)
      .set(e.admin.auth)
      .send({ merchantId: null, reason: 'Dejó el mercado' })
      .expect(200);

    await request(t.http).get(`${API}/me/sub-orders/${sub}`).set(c.auth).expect(404);
    await request(t.http).post(`${API}/me/sub-orders/${sub}/accept`).set(c.auth).expect(404);
    const bandeja = await request(t.http).get(`${API}/me/sub-orders`).set(c.auth).expect(200);
    expect(bandeja.body.items).toEqual([]);
  });

  describe('el cliente X frente a un pedido de Y', () => {
    const verComo = async (cliente: typeof e.cliente, id: string): Promise<Respuesta> => {
      const res = await request(t.http).get(`${API}/me/orders/${id}`).set(cliente.auth);
      return { status: res.status, body: res.body, headers: res.headers as Record<string, string> };
    };
    const cancelarComo = async (
      cliente: typeof e.cliente,
      pedidoId: string,
      subId: string,
    ): Promise<Respuesta> => {
      const res = await request(t.http)
        .post(`${API}/me/orders/${pedidoId}/sub-orders/${subId}/cancel`)
        .set(cliente.auth);
      return { status: res.status, body: res.body, headers: res.headers as Record<string, string> };
    };

    it('RB-01 ver el pedido de otro cliente → 404 idéntico al de un pedido inexistente y al de un id no UUID', async () => {
      await nuevoPedido();
      const x = await sesionDe(t, 'CLIENTE');
      const ajeno = await verComo(x, pedido.id);
      expect(ajeno.status).toBe(404);
      expect(ajeno.body).toMatchObject({ statusCode: 404, code: 'NO_ENCONTRADO' });
      expect(huella(ajeno)).toEqual(huella(await verComo(x, randomUUID())));
      expect(huella(ajeno)).toEqual(huella(await verComo(x, 'no-es-un-uuid')));
    });

    it('RB-01 cancelar el subpedido de otro cliente → 404 idéntico y el subpedido y el stock no cambian', async () => {
      await nuevoPedido();
      const x = await sesionDe(t, 'CLIENTE');
      const stock = await stockEnBd(t, e.palta.id);
      const ajeno = await cancelarComo(x, pedido.id, subB);
      expect(ajeno.status).toBe(404);
      expect(huella(ajeno)).toEqual(huella(await cancelarComo(x, randomUUID(), randomUUID())));
      expect(huella(ajeno)).toEqual(huella(await cancelarComo(x, 'x', 'y')));
      const [b] = await t.sql<
        { status: string }[]
      >`select status from sub_orders where id = ${subB}`;
      expect(b!.status).toBe('PENDIENTE');
      expect(await stockEnBd(t, e.palta.id)).toBe(stock);
    });

    it('RB-01 "Mis pedidos" de X no incluye los de Y', async () => {
      await nuevoPedido();
      const x = await sesionDe(t, 'CLIENTE');
      const lista = await request(t.http).get(`${API}/me/orders`).set(x.auth).expect(200);
      expect(lista.body.items).toEqual([]);
    });

    it('SC-005 un subpedido de OTRO pedido bajo un pedido propio → 404', async () => {
      await nuevoPedido();
      const propio = pedido;
      await t.sql`update products set stock = 1000 where id in (${e.platano.id}, ${e.palta.id})`;
      const otro = await pedidoDeDos(t, e); // mismo cliente, otro pedido
      const subDeOtro = subpedidoDe(otro, e.puestoA.id).id;
      const res = await cancelarComo(e.cliente, propio.id, subDeOtro);
      expect(res.status).toBe(404);
      const [s] = await t.sql<
        { status: string }[]
      >`select status from sub_orders where id = ${subDeOtro}`;
      expect(s!.status).toBe('PENDIENTE');
    });
  });
});
