import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sesionDe } from './setup/fixtures.js';
import {
  escenarioPedidos,
  pedir,
  stockEnBd,
  type EscenarioPedidos,
  type PedidoRespuesta,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// T050 — FR-026 / RB-03: un doble toque nunca crea dos pedidos ni descuenta dos veces.

describe('idempotencia de POST /orders', () => {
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

  const contar = async (clienteId: string) => {
    const [r] = await t.sql<{ pedidos: string; movimientos: string; auditoria: string }[]>`
      select (select count(*) from orders where customer_id = ${clienteId}) as pedidos,
             (select count(*) from stock_movements sm join sub_orders so on so.id = sm.sub_order_id
                join orders o on o.id = so.order_id where o.customer_id = ${clienteId}) as movimientos,
             (select count(*) from audit_log where actor_id = ${clienteId}
                and action in ('PEDIDO_CREADO', 'STOCK_DESCONTADO')) as auditoria`;
    return {
      pedidos: Number(r!.pedidos),
      movimientos: Number(r!.movimientos),
      auditoria: Number(r!.auditoria),
    };
  };

  const items = (p: EscenarioPedidos) => [
    { productId: p.platano.id, quantity: '0.500' },
    { productId: p.palta.id, quantity: '2' },
  ];

  it('FR-026 misma clave y mismo contenido → 200 con el mismo pedido, un solo conjunto de movimientos y auditoría, y stock descontado una vez', async () => {
    const cliente = await sesionDe(t, 'CLIENTE');
    const clave = randomUUID();
    const platano0 = Number(await stockEnBd(t, e.platano.id));
    const palta0 = Number(await stockEnBd(t, e.palta.id));

    const primero = await pedir(t, cliente, items(e), { clave }).expect(201);
    const segundo = await pedir(t, cliente, items(e), { clave }).expect(200);
    const tercero = await pedir(t, cliente, items(e), { clave }).expect(200);

    expect(segundo.body).toEqual(primero.body);
    expect(tercero.body).toEqual(primero.body);
    expect(await contar(cliente.usuario.id)).toEqual({ pedidos: 1, movimientos: 2, auditoria: 3 });
    expect(Number(await stockEnBd(t, e.platano.id))).toBeCloseTo(platano0 - 0.5, 3);
    expect(Number(await stockEnBd(t, e.palta.id))).toBe(palta0 - 2);
  });

  it('FR-026 misma clave con otro contenido → 409 OPERACION_NO_PERMITIDA (CLAVE_IDEMPOTENCIA_REUTILIZADA) sin cambios', async () => {
    const cliente = await sesionDe(t, 'CLIENTE');
    const clave = randomUUID();
    await pedir(t, cliente, items(e), { clave }).expect(201);
    const stock = await stockEnBd(t, e.palta.id);
    const res = await pedir(t, cliente, [{ productId: e.palta.id, quantity: '5' }], {
      clave,
    }).expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'CLAVE_IDEMPOTENCIA_REUTILIZADA' },
    });
    expect(await stockEnBd(t, e.palta.id)).toBe(stock);
    expect((await contar(cliente.usuario.id)).pedidos).toBe(1);
  });

  it('FR-026 la misma clave en dos clientes distintos no choca: cada uno crea su pedido', async () => {
    const x = await sesionDe(t, 'CLIENTE');
    const y = await sesionDe(t, 'CLIENTE');
    const clave = randomUUID();
    const px = (await pedir(t, x, items(e), { clave }).expect(201)).body as PedidoRespuesta;
    const py = (await pedir(t, y, items(e), { clave }).expect(201)).body as PedidoRespuesta;
    expect(px.id).not.toBe(py.id);
  });

  it('FR-026 el orden de las líneas y las líneas repetidas que suman lo mismo cuentan como la misma petición', async () => {
    const cliente = await sesionDe(t, 'CLIENTE');
    const clave = randomUUID();
    const primero = await pedir(t, cliente, items(e), { clave }).expect(201);
    const alReves = await pedir(t, cliente, [...items(e)].reverse(), { clave }).expect(200);
    expect(alReves.body.id).toBe(primero.body.id);
    // 0,25 + 0,25 kg de plátano = 0,5 kg; y la palta en una sola línea.
    const repartido = await pedir(
      t,
      cliente,
      [
        { productId: e.palta.id, quantity: '2' },
        { productId: e.platano.id, quantity: '0.250' },
        { productId: e.platano.id, quantity: '0.250' },
      ],
      { clave },
    ).expect(200);
    expect(repartido.body.id).toBe(primero.body.id);
    expect((await contar(cliente.usuario.id)).pedidos).toBe(1);
  });

  it('FR-026 un 409 por stock NO consume la clave: al reponer el stock, reintentar con la misma clave crea el pedido', async () => {
    const cliente = await sesionDe(t, 'CLIENTE');
    const clave = randomUUID();
    await t.sql`update products set stock = 1 where id = ${e.palta.id}`;
    const fallo = await pedir(t, cliente, [{ productId: e.palta.id, quantity: '3' }], {
      clave,
    }).expect(409);
    expect(fallo.body.code).toBe('STOCK_INSUFICIENTE');
    expect((await contar(cliente.usuario.id)).pedidos).toBe(0);

    await t.sql`update products set stock = 20 where id = ${e.palta.id}`;
    const ok = await pedir(t, cliente, [{ productId: e.palta.id, quantity: '3' }], {
      clave,
    }).expect(201);
    expect((ok.body as PedidoRespuesta).totalCents).toBe(600);
    expect(Number(await stockEnBd(t, e.palta.id))).toBe(17);
  });

  it('RB-03 10 peticiones simultáneas con la misma clave → un 201 y nueve 200, un pedido, stock descontado una vez', async () => {
    const cliente = await sesionDe(t, 'CLIENTE');
    await t.sql`update products set stock = 50 where id = ${e.palta.id}`;
    const clave = randomUUID();
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, () =>
        pedir(t, cliente, [{ productId: e.palta.id, quantity: '4' }], { clave }),
      ),
    );
    const estados = respuestas.map((r) => r.status).sort((a, b) => a - b);
    expect(estados).toEqual([200, 200, 200, 200, 200, 200, 200, 200, 200, 201]);
    expect(new Set(respuestas.map((r) => r.body.id)).size).toBe(1);
    expect(await contar(cliente.usuario.id)).toEqual({ pedidos: 1, movimientos: 1, auditoria: 2 });
    expect(Number(await stockEnBd(t, e.palta.id))).toBe(46);
  });
});
