import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  conectar,
  crearPedidoSql,
  esError,
  insertarCategoria,
  insertarProducto,
  insertarPuesto,
  insertarUsuario,
  stockDe,
  type ResultadoPedido,
} from './setup/pedidos-sql.js';

// Spec 011: cotizar_pedido (SQL). B5: la cotización coincide con el total del pedido creado y no toca el stock.

const sql = conectar();

interface Cot {
  puestos: { stall: { stallId: string }; itemCount: number; subtotalCents: number }[];
  itemCount: number;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
}

describe('cotizar_pedido (SQL)', () => {
  beforeEach(async () => {
    await sql.unsafe(
      'truncate order_items, sub_orders, orders, stock_movements, product_images, products, categories, stores, stalls, sectors, users cascade',
    );
  });
  afterAll(async () => {
    await sql.end();
  });

  it('B5 el subtotal cotizado es el del pedido creado y el stock no cambia al cotizar', async () => {
    const cat = await insertarCategoria(sql);
    const cliente = await insertarUsuario(sql, 'CLIENTE');
    const a = await insertarPuesto(sql);
    const b = await insertarPuesto(sql);
    const p1 = await insertarProducto(sql, a.id, cat, { price_cents: 350, stock: '10.000' });
    const p2 = await insertarProducto(sql, b.id, cat, {
      sale_mode: 'POR_UNIDAD',
      presentation: 'unidad',
      price_cents: 200,
      stock: '12',
    });
    const items = [
      { product_id: p1, quantity: '0.250' },
      { product_id: p2, quantity: '3' },
    ];
    const antes = [await stockDe(sql, p1), await stockDe(sql, p2)];
    const [f] = await sql<{ c: Cot }[]>`
      select cotizar_pedido(${sql.json(items)}::jsonb, 500) as c`;
    const cot = f!.c;
    expect([await stockDe(sql, p1), await stockDe(sql, p2)]).toEqual(antes);
    expect(cot.puestos).toHaveLength(2);
    expect(cot.shippingCents).toBe(500);
    expect(cot.totalCents).toBe(cot.subtotalCents + 500);

    const r = (await crearPedidoSql(sql, cliente, items)) as ResultadoPedido;
    expect(esError(r)).toBe(false);
    const [o] = await sql<{ subtotal: string }[]>`
      select coalesce(sum(subtotal_cents), 0) as subtotal from sub_orders where order_id = ${r.order_id}`;
    expect(Number(o!.subtotal)).toBe(cot.subtotalCents);
  });

  it('un producto inexistente falla igual que crear_pedido', async () => {
    const items = [{ product_id: '00000000-0000-4000-8000-000000000000', quantity: '1' }];
    await expect(sql`select cotizar_pedido(${sql.json(items)}::jsonb, 0)`).rejects.toMatchObject({
      code: 'P0001',
    });
  });
});
