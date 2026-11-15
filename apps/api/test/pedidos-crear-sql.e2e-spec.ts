import { randomUUID } from 'node:crypto';
import { calcularSubtotalCentimos, cantidadAMilesimas } from '@mercado/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { validarDetalles } from '../src/modules/audit/domain/detalles-por-accion.js';
import type { AccionAuditoria } from '@mercado/shared';
import {
  conectar,
  contarFilas,
  crearPedidoSql,
  esError,
  insertarCategoria,
  insertarProducto,
  insertarPuesto,
  insertarUsuario,
  stockDe,
  subpedidosDe,
  type ErrorFuncion,
  type ResultadoPedido,
} from './setup/pedidos-sql.js';

// crear_pedido llamada directamente con SQL (specs 005+006, research R3). Todo o nada, snapshots,
// validaciones y precedencia de errores.

const sql = conectar();

function ok(r: ResultadoPedido | ErrorFuncion): ResultadoPedido {
  if (esError(r))
    throw new Error(`Se esperaba éxito y llegó ${r.codigo}: ${JSON.stringify(r.detalle)}`);
  return r;
}
function fallo(r: ResultadoPedido | ErrorFuncion): ErrorFuncion {
  if (!esError(r)) throw new Error('Se esperaba un error y se creó el pedido');
  return r;
}

async function escenario() {
  const categoria = await insertarCategoria(sql);
  const cliente = await insertarUsuario(sql, 'CLIENTE');
  const puestoA = await insertarPuesto(sql);
  const puestoB = await insertarPuesto(sql);
  const platano = await insertarProducto(sql, puestoA.id, categoria, {
    name: 'Plátano de seda',
    price_cents: 350,
    stock: '10.000',
  });
  const palta = await insertarProducto(sql, puestoB.id, categoria, {
    name: 'Palta fuerte',
    sale_mode: 'POR_UNIDAD',
    presentation: 'unidad',
    price_cents: 200,
    stock: '12',
  });
  return { categoria, cliente, puestoA, puestoB, platano, palta };
}

describe('crear_pedido (SQL)', () => {
  beforeEach(async () => {
    await sql.unsafe(
      'truncate order_items, sub_orders, orders, stock_movements, product_images, products, categories, stores, stalls, sectors, users cascade',
    );
  });
  afterAll(async () => {
    await sql.end();
  });

  it('FR-011 FR-010 FR-015 camino feliz con 2 puestos: pedido, subpedidos, snapshots, stock y movimientos', async () => {
    const e = await escenario();
    const { order_id, reutilizado } = ok(
      await crearPedidoSql(sql, e.cliente, [
        { product_id: e.platano, quantity: '0.250' },
        { product_id: e.palta, quantity: '3' },
      ]),
    );
    expect(reutilizado).toBe(false);

    const [pedido] = await sql`select * from orders where id = ${order_id}`;
    expect(pedido).toMatchObject({
      customer_id: e.cliente,
      payment_status: 'NO_APLICA',
      delivery_method: 'RECOJO',
    });
    // 350 × 0,25 = 87,5 → 88 ; 200 × 3 = 600
    expect(Number(pedido!.total_cents)).toBe(688);

    const subs = await subpedidosDe(sql, order_id);
    expect(subs).toHaveLength(2);
    expect(subs.every((s) => s.status === 'PENDIENTE')).toBe(true);
    expect(subs.map((s) => Number(s.subtotal_cents)).sort((a, b) => a - b)).toEqual([88, 600]);

    const items = await sql`select * from order_items order by product_name`;
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.product_id === e.platano)).toMatchObject({
      product_name: 'Plátano de seda',
      sale_mode: 'POR_KILO',
      unit_price_cents: 350,
      quantity: '0.250',
      subtotal_cents: 88,
    });

    expect(await stockDe(sql, e.platano)).toBe('9.750');
    expect(await stockDe(sql, e.palta)).toBe('9.000');

    const mov = await sql`select product_id, type, quantity, stock_before, stock_after, reason
                          from stock_movements order by id`;
    expect(mov).toHaveLength(2);
    expect(mov.every((m) => m.type === 'DESCUENTO' && m.reason === 'Pedido creado')).toBe(true);

    const acciones = await sql<{ action: string }[]>`
      select action from audit_log where action in ('PEDIDO_CREADO', 'STOCK_DESCONTADO')
        and actor_id = ${e.cliente}`; // audit_log no se vacía: se acota a este cliente
    expect(acciones.filter((a) => a.action === 'PEDIDO_CREADO')).toHaveLength(1);
    expect(acciones.filter((a) => a.action === 'STOCK_DESCONTADO')).toHaveLength(2);
  });

  it('SC-006 el redondeo SQL coincide con calcularSubtotalCentimos (incluido el mínimo de 1 céntimo)', async () => {
    const e = await escenario();
    const barato = await insertarProducto(sql, e.puestoA.id, e.categoria, {
      name: 'Hierba',
      price_cents: 1,
    });
    const casos: [string, number, string][] = [
      [e.platano, 350, '0.250'],
      [e.platano, 350, '1.750'],
      [e.platano, 350, '3'],
      [barato, 1, '0.250'],
    ];
    for (const [producto, precio, cantidad] of casos) {
      const { order_id } = ok(
        await crearPedidoSql(sql, e.cliente, [{ product_id: producto, quantity: cantidad }]),
      );
      const [item] = await sql`select oi.subtotal_cents from order_items oi
        join sub_orders so on so.id = oi.sub_order_id where so.order_id = ${order_id}`;
      expect(item!.subtotal_cents).toBe(
        calcularSubtotalCentimos(precio, cantidadAMilesimas(cantidad)),
      );
    }
  });

  it('RB-03 todo o nada: un ítem sin stock revierte TODO (ni pedido, ni movimientos, ni auditoría)', async () => {
    const e = await escenario();
    const antes = await contarFilas(sql);
    const r = fallo(
      await crearPedidoSql(sql, e.cliente, [
        { product_id: e.platano, quantity: '1' },
        { product_id: e.palta, quantity: '13' }, // stock 12
      ]),
    );
    expect(r.codigo).toBe('STOCK_INSUFICIENTE');
    expect(r.detalle.productos).toEqual([
      {
        productId: e.palta,
        nombre: 'Palta fuerte',
        solicitado: '13.000',
        disponible: '12.000',
      },
    ]);
    expect(await contarFilas(sql)).toEqual(antes);
    expect(await stockDe(sql, e.platano)).toBe('10.000');
    expect(await stockDe(sql, e.palta)).toBe('12.000');
  });

  it('RB-03 informa TODOS los productos sin stock, no solo el primero', async () => {
    const e = await escenario();
    const r = fallo(
      await crearPedidoSql(sql, e.cliente, [
        { product_id: e.platano, quantity: '11' },
        { product_id: e.palta, quantity: '13' },
      ]),
    );
    expect(r.codigo).toBe('STOCK_INSUFICIENTE');
    expect((r.detalle.productos as unknown[]).length).toBe(2);
  });

  it('FR-014 producto inactivo, puesto no ACTIVO, comerciante suspendido y producto inexistente → OPERACION_NO_PERMITIDA', async () => {
    const e = await escenario();
    const categoria = e.categoria;
    const inactivo = await insertarProducto(sql, e.puestoA.id, categoria, { status: 'INACTIVO' });
    const suspendido = await insertarPuesto(sql, { estado: 'SUSPENDIDO' });
    const enSuspendido = await insertarProducto(sql, suspendido.id, categoria);
    const comercianteSuspendido = await insertarUsuario(sql, 'COMERCIANTE', 'SUSPENDIDA');
    const puestoDeSuspendido = await insertarPuesto(sql, { comercianteId: comercianteSuspendido });
    const deComercianteSuspendido = await insertarProducto(sql, puestoDeSuspendido.id, categoria);
    const antes = await contarFilas(sql);

    for (const id of [inactivo, enSuspendido, deComercianteSuspendido, randomUUID()]) {
      const r = fallo(
        await crearPedidoSql(sql, e.cliente, [
          { product_id: e.platano, quantity: '1' },
          { product_id: id, quantity: '1' },
        ]),
      );
      expect(r.codigo).toBe('OPERACION_NO_PERMITIDA');
      expect(r.detalle.regla).toBe('PRODUCTO_NO_DISPONIBLE');
      expect((r.detalle.productos as { productId: string }[]).map((p) => p.productId)).toEqual([
        id,
      ]);
    }
    expect(await contarFilas(sql)).toEqual(antes);
    expect(await stockDe(sql, e.platano)).toBe('10.000');
  });

  it('FR-008 cantidad inválida por modo → VALIDACION con el campo, sin cambios', async () => {
    const e = await escenario();
    const antes = await contarFilas(sql);
    const casos: [string, string][] = [
      [e.platano, '0.1'],
      [e.platano, '0.3'],
      [e.platano, '0'],
      [e.platano, '100.25'],
      [e.palta, '1.5'],
      [e.palta, '0'],
      [e.palta, '101'],
    ];
    for (const [producto, cantidad] of casos) {
      const r = fallo(
        await crearPedidoSql(sql, e.cliente, [{ product_id: producto, quantity: cantidad }]),
      );
      expect(r.codigo, `${producto} ${cantidad}`).toBe('VALIDACION');
      expect(r.detalle.campos).toEqual([expect.objectContaining({ campo: 'items.0.quantity' })]);
    }
    expect(await contarFilas(sql)).toEqual(antes);
  });

  it('FR-027 más de 50 líneas distintas o ninguna → VALIDACION; 50 se aceptan', async () => {
    const e = await escenario();
    const muchos: { product_id: string; quantity: string }[] = [];
    for (let i = 0; i < 51; i++) {
      muchos.push({
        product_id: await insertarProducto(sql, e.puestoA.id, e.categoria, {
          name: `Producto ${i}`,
          stock: '5',
        }),
        quantity: '1',
      });
    }
    expect(fallo(await crearPedidoSql(sql, e.cliente, muchos)).codigo).toBe('VALIDACION');
    expect(fallo(await crearPedidoSql(sql, e.cliente, [])).codigo).toBe('VALIDACION');
    ok(await crearPedidoSql(sql, e.cliente, muchos.slice(0, 50)));
  });

  it('FR-010 precedencia: VALIDACION → NO_DISPONIBLE → STOCK_INSUFICIENTE', async () => {
    const e = await escenario();
    const inactivo = await insertarProducto(sql, e.puestoA.id, e.categoria, { status: 'INACTIVO' });
    // sin stock + inactivo: gana NO_DISPONIBLE
    expect(
      fallo(
        await crearPedidoSql(sql, e.cliente, [
          { product_id: e.palta, quantity: '99' },
          { product_id: inactivo, quantity: '1' },
        ]),
      ).codigo,
    ).toBe('OPERACION_NO_PERMITIDA');
    // cantidad inválida + sin stock: gana VALIDACION
    expect(
      fallo(
        await crearPedidoSql(sql, e.cliente, [
          { product_id: e.palta, quantity: '99' },
          { product_id: e.platano, quantity: '0.1' },
        ]),
      ).codigo,
    ).toBe('VALIDACION');
  });

  it('FR-027 las líneas repetidas de un producto se suman', async () => {
    const e = await escenario();
    const { order_id } = ok(
      await crearPedidoSql(sql, e.cliente, [
        { product_id: e.palta, quantity: '2' },
        { product_id: e.palta, quantity: '3' },
      ]),
    );
    const items =
      await sql`select quantity from order_items oi join sub_orders so on so.id = oi.sub_order_id
                            where so.order_id = ${order_id}`;
    expect(items).toHaveLength(1);
    expect(items[0]!.quantity).toBe('5.000');
    expect(await stockDe(sql, e.palta)).toBe('7.000');
  });

  it('FR-011 un pedido con un solo puesto genera un único subpedido', async () => {
    const e = await escenario();
    const { order_id } = ok(
      await crearPedidoSql(sql, e.cliente, [{ product_id: e.platano, quantity: '1' }]),
    );
    expect(await subpedidosDe(sql, order_id)).toHaveLength(1);
  });

  it('Principio IX solo un CLIENTE activo puede crear pedidos', async () => {
    const e = await escenario();
    const comerciante = await insertarUsuario(sql, 'COMERCIANTE');
    const suspendido = await insertarUsuario(sql, 'CLIENTE', 'SUSPENDIDA');
    for (const quien of [comerciante, suspendido, randomUUID()]) {
      expect(
        fallo(await crearPedidoSql(sql, quien, [{ product_id: e.platano, quantity: '1' }])).codigo,
      ).toBe('ACCESO_DENEGADO');
    }
  });

  it('RB-12 la auditoría lleva IP y requestId de p_ctx y cada fila pasa validarDetalles', async () => {
    const e = await escenario();
    const { order_id } = ok(
      await crearPedidoSql(
        sql,
        e.cliente,
        [
          { product_id: e.platano, quantity: '0.5' },
          { product_id: e.palta, quantity: '2' },
        ],
        randomUUID(),
        { ip: '203.0.113.7', requestId: 'req-123' },
      ),
    );
    const filas = await sql<
      {
        action: string;
        actor_id: string;
        actor_role: string;
        ip: string;
        request_id: string;
        details: Record<string, unknown>;
        result: string;
      }[]
    >`select action, actor_id, actor_role, host(ip) as ip, request_id, details, result from audit_log where entity_id = ${order_id} or details ->> 'pedidoId' = ${order_id} order by id`;
    expect(filas.map((f) => f.action).sort()).toEqual([
      'PEDIDO_CREADO',
      'STOCK_DESCONTADO',
      'STOCK_DESCONTADO',
    ]);
    for (const f of filas) {
      expect(f).toMatchObject({
        actor_id: e.cliente,
        actor_role: 'CLIENTE',
        ip: '203.0.113.7',
        request_id: 'req-123',
        result: 'OK',
      });
      expect(() => validarDetalles(f.action as AccionAuditoria, f.details)).not.toThrow();
    }
  });
});
