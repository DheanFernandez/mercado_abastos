import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearCategoria, crearProducto } from './setup/catalogo.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedir,
  stockEnBd,
  type EscenarioPedidos,
  type PedidoRespuesta,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// T052 — RB-03: sin sobreventa, sin interbloqueos y sin doble devolución bajo carga simultánea, contra el
// PostgreSQL real de pruebas (sin dobles). Ver tests/concurrencia/README.md.

// Estas pruebas lanzan cientos de peticiones desde una sola IP: el tope por IP se sube para que no interfiera
// (su propio comportamiento se prueba en pedidos-limites).
const anterior = process.env.ORDERS_RL_CREAR_IP;

/** Generador determinista (mulberry32) para la mezcla con semilla fija. */
function aleatorio(semilla: number) {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('RB-03 concurrencia sobre el stock', () => {
  let t: AppPrueba;
  let e: EscenarioPedidos;
  let categoriaId: string;
  let clientes: SesionDePrueba[];

  beforeAll(async () => {
    process.env.ORDERS_RL_CREAR_IP = '100000/900';
    t = await crearAppPrueba();
    await t.limpiar();
    e = await escenarioPedidos(t);
    categoriaId = (await crearCategoria(t, e.admin)).id;
    clientes = [];
    for (let i = 0; i < 40; i++) clientes.push(await sesionDe(t, 'CLIENTE'));
  });
  afterAll(async () => {
    await t.cerrar();
    if (anterior === undefined) delete process.env.ORDERS_RL_CREAR_IP;
    else process.env.ORDERS_RL_CREAR_IP = anterior;
  });

  const producto = (puestoId: string, comerciante: SesionDePrueba, datos: object = {}) =>
    crearProducto(t, comerciante, puestoId, categoriaId, {
      name: `Producto ${randomUUID().slice(0, 6)}`,
      saleMode: 'POR_UNIDAD',
      presentation: 'unidad',
      priceCents: 100,
      ...datos,
    });

  const movimientos = async (productoId: string) => {
    const [r] = await t.sql<{ descuento: string; devolucion: string }[]>`
      select coalesce(sum(quantity) filter (where type = 'DESCUENTO'), 0) as descuento,
             coalesce(sum(quantity) filter (where type = 'DEVOLUCION'), 0) as devolucion
        from stock_movements where product_id = ${productoId}`;
    return { descuento: Number(r!.descuento), devolucion: Number(r!.devolucion) };
  };
  const pedidosCon = async (productoId: string) => {
    const [r] = await t.sql<{ n: string }[]>`
      select count(distinct so.order_id) as n from order_items oi
        join sub_orders so on so.id = oi.sub_order_id where oi.product_id = ${productoId}`;
    return Number(r!.n);
  };
  const cuenta = (res: { status: number }[], estado: number) =>
    res.filter((r) => r.status === estado).length;

  it('RB-03 20 peticiones simultáneas sobre stock para 5 → exactamente 5 con 201 y 15 con 409 STOCK_INSUFICIENTE, stock final 0 y nunca negativo', async () => {
    const p = await producto(e.puestoA.id, e.a, { stock: '5' });
    const respuestas = await Promise.all(
      clientes.slice(0, 20).map((c) => pedir(t, c, [{ productId: p.id, quantity: '1' }])),
    );
    const exitos = cuenta(respuestas, 201);
    const rechazos = respuestas.filter((r) => r.status === 409);
    const stockFinal = await stockEnBd(t, p.id);
    const m = await movimientos(p.id);
    // Cifras para la evidencia del Bloque B.
    console.info(
      `[T052] 20 peticiones / stock 5: ${exitos} éxitos, ${rechazos.length} 409, stock final ${stockFinal}, Σ DESCUENTO ${m.descuento}, pedidos ${await pedidosCon(p.id)}`,
    );

    expect(respuestas.map((r) => r.status).filter((s) => s !== 201 && s !== 409)).toEqual([]);
    expect(exitos).toBe(5);
    expect(rechazos).toHaveLength(15);
    expect(rechazos.every((r) => r.body.code === 'STOCK_INSUFICIENTE')).toBe(true);
    expect(Number(stockFinal)).toBe(0);
    expect(m.descuento).toBe(5); // SC-003: Σ DESCUENTO = stock inicial − final = 5
    expect(await pedidosCon(p.id)).toBe(5);
  });

  it('RB-03 por kilo: stock 2,5 kg y 20 peticiones de 0,5 kg → 5 éxitos y stock 0', async () => {
    const p = await producto(e.puestoA.id, e.a, {
      saleMode: 'POR_KILO',
      presentation: 'kg',
      stock: '2.500',
    });
    const respuestas = await Promise.all(
      clientes.slice(0, 20).map((c) => pedir(t, c, [{ productId: p.id, quantity: '0.5' }])),
    );
    expect(cuenta(respuestas, 201)).toBe(5);
    expect(cuenta(respuestas, 409)).toBe(15);
    expect(Number(await stockEnBd(t, p.id))).toBe(0);
    expect((await movimientos(p.id)).descuento).toBeCloseTo(2.5, 3);
  });

  it('RB-03 sin interbloqueos: pedidos con los productos A y B en orden distinto (A,B y B,A), 40 a la vez → todos 201, ningún 500', async () => {
    const a = await producto(e.puestoA.id, e.a, { stock: '1000' });
    const b = await producto(e.puestoB.id, e.b, { stock: '1000' });
    const respuestas = await Promise.all(
      clientes.map((c, i) =>
        pedir(
          t,
          c,
          i % 2 === 0
            ? [
                { productId: a.id, quantity: '1' },
                { productId: b.id, quantity: '1' },
              ]
            : [
                { productId: b.id, quantity: '1' },
                { productId: a.id, quantity: '1' },
              ],
        ),
      ),
    );
    expect(respuestas.map((r) => r.status)).toEqual(Array(40).fill(201));
    expect(Number(await stockEnBd(t, a.id))).toBe(960);
    expect(Number(await stockEnBd(t, b.id))).toBe(960);
    // Ningún interbloqueo (40P01) en el registro de la BD de pruebas se traduciría en un 500.
    expect(respuestas.some((r) => r.status >= 500)).toBe(false);
  });

  it('RB-03 todo o nada: pedidos de dos puestos que compiten por un producto compartido no dejan restos', async () => {
    const escaso = await producto(e.puestoA.id, e.a, { stock: '3' });
    const holgado = await producto(e.puestoB.id, e.b, { stock: '100' });
    const respuestas = await Promise.all(
      clientes.slice(0, 20).map((c, i) =>
        i < 12
          ? pedir(t, c, [
              { productId: holgado.id, quantity: '1' }, // orden distinto al de bloqueo, a propósito
              { productId: escaso.id, quantity: '1' },
            ])
          : pedir(t, c, [{ productId: escaso.id, quantity: '1' }]),
      ),
    );
    expect(cuenta(respuestas, 201)).toBe(3);
    expect(cuenta(respuestas, 409)).toBe(17);
    expect(Number(await stockEnBd(t, escaso.id))).toBe(0);
    // Los pedidos de dos puestos que fallaron NO descontaron el producto holgado.
    const conHolgado = respuestas.filter((r, i) => i < 12 && r.status === 201).length;
    expect(Number(await stockEnBd(t, holgado.id))).toBe(100 - conHolgado);
    expect((await movimientos(holgado.id)).descuento).toBe(conHolgado);
    expect((await movimientos(escaso.id)).descuento).toBe(3);
  });

  it('RB-03 cancelar y rechazar el mismo subpedido a la vez → un solo 200 y una sola devolución (10 pedidos)', async () => {
    const p = await producto(e.puestoA.id, e.a, { stock: '100' });
    for (let ronda = 0; ronda < 10; ronda++) {
      const cliente = clientes[ronda]!;
      const creado = (await pedir(t, cliente, [{ productId: p.id, quantity: '5' }]).expect(201))
        .body as PedidoRespuesta;
      const sub = creado.subOrders[0]!.id;
      const cancelar = () =>
        request(t.http)
          .post(`${API}/me/orders/${creado.id}/sub-orders/${sub}/cancel`)
          .set(cliente.auth);
      const rechazar = () =>
        request(t.http)
          .post(`${API}/me/sub-orders/${sub}/reject`)
          .set(e.a.auth)
          .send({ reason: 'Sin existencias hoy' });
      const respuestas = await Promise.all([
        cancelar(),
        rechazar(),
        cancelar(),
        rechazar(),
        cancelar(),
        rechazar(),
      ]);
      expect(cuenta(respuestas, 200), `ronda ${ronda}`).toBe(1);
      expect(cuenta(respuestas, 409), `ronda ${ronda}`).toBe(5);
    }
    const m = await movimientos(p.id);
    expect(m.descuento).toBe(50);
    expect(m.devolucion).toBe(50); // una sola devolución por pedido
    expect(Number(await stockEnBd(t, p.id))).toBe(100);
  });

  it('RB-03 mezcla con semilla fija de compras y cancelaciones simultáneas: stock_final = stock_inicial − ΣDESCUENTO + ΣDEVOLUCION y nunca negativo', async () => {
    const aleatoriamente = aleatorio(20261115);
    const inicial = 40;
    const p = await producto(e.puestoA.id, e.a, { stock: String(inicial) });

    // Fase 1: 40 compras de 1 a 3 unidades a la vez (más demanda que stock).
    const fase1 = await Promise.all(
      clientes.map((c) =>
        pedir(t, c, [{ productId: p.id, quantity: String(1 + Math.floor(aleatoriamente() * 3)) }]),
      ),
    );
    const creados = fase1.filter((r) => r.status === 201).map((r) => r.body as PedidoRespuesta);
    expect(creados.length).toBeGreaterThan(5);
    expect(fase1.every((r) => r.status === 201 || r.status === 409)).toBe(true);

    // Fase 2: la mitad de los pedidos se cancelan mientras otros clientes vuelven a comprar.
    const trabajos: Promise<{ status: number }>[] = [];
    creados.forEach((pedido, i) => {
      if (aleatoriamente() < 0.5) {
        trabajos.push(
          request(t.http)
            .post(`${API}/me/orders/${pedido.id}/sub-orders/${pedido.subOrders[0]!.id}/cancel`)
            .set(clientes[fase1.findIndex((r) => r.body?.id === pedido.id)]!.auth),
        );
      }
      if (i % 3 === 0) {
        trabajos.push(
          pedir(t, clientes[(i + 7) % 40]!, [
            { productId: p.id, quantity: String(1 + Math.floor(aleatoriamente() * 3)) },
          ]),
        );
      }
    });
    const fase2 = await Promise.all(trabajos);
    expect(fase2.every((r) => [200, 201, 409].includes(r.status))).toBe(true);

    const m = await movimientos(p.id);
    const final = Number(await stockEnBd(t, p.id));
    console.info(
      `[T052] mezcla semilla 20261115: ΣDESCUENTO ${m.descuento}, ΣDEVOLUCION ${m.devolucion}, stock final ${final}`,
    );
    expect(final).toBeGreaterThanOrEqual(0);
    expect(final).toBe(inicial - m.descuento + m.devolucion);
    // Cada devolución corresponde a un subpedido cancelado, y solo a uno.
    const [c] = await t.sql<{ n: string; d: string }[]>`
      select count(*) filter (where status = 'CANCELADO') as n,
             (select count(*) from stock_movements where product_id = ${p.id} and type = 'DEVOLUCION') as d
        from sub_orders so join order_items oi on oi.sub_order_id = so.id where oi.product_id = ${p.id}`;
    expect(Number(c!.d)).toBe(Number(c!.n));
  });
});
