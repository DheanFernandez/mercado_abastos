import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cambiarEstadoSql,
  conectar,
  crearPedidoSql,
  esError,
  insertarCategoria,
  insertarProducto,
  insertarPuesto,
  insertarUsuario,
  type ResultadoPedido,
} from './setup/pedidos-sql.js';

// Spec 011: código de pedido AYM-XXXXXX (FR-code) y tiempos por subpedido, vía las funciones SQL.

const sql = conectar(6);
const FORMATO = /^AYM-[2-9A-HJKMNP-TV-Z]{6}$/;

async function escenario() {
  const categoria = await insertarCategoria(sql);
  const cliente = await insertarUsuario(sql, 'CLIENTE');
  const puesto = await insertarPuesto(sql);
  const producto = await insertarProducto(sql, puesto.id, categoria, { stock: '1000.000' });
  return { cliente, puesto, producto };
}

describe('código de pedido y tiempos (SQL)', () => {
  beforeEach(async () => {
    await sql.unsafe(
      'truncate order_items, sub_orders, orders, stock_movements, product_images, products, categories, stores, stalls, sectors, users cascade',
    );
  });
  afterAll(async () => {
    await sql.end();
  });

  it('50 pedidos: todos con código único y con el formato AYM-XXXXXX', async () => {
    const e = await escenario();
    for (let i = 0; i < 50; i++) {
      const r = await crearPedidoSql(sql, e.cliente, [
        { product_id: e.producto, quantity: '0.250' },
      ]);
      expect(esError(r) ? JSON.stringify(r) : 'ok').toBe('ok');
    }
    const filas = await sql<{ code: string }[]>`select code from orders`;
    expect(filas).toHaveLength(50);
    expect(new Set(filas.map((f) => f.code)).size).toBe(50);
    for (const f of filas) expect(f.code).toMatch(FORMATO);
  });

  it('20 creaciones en paralelo producen 20 códigos distintos', async () => {
    const e = await escenario();
    const rs = await Promise.all(
      Array.from({ length: 20 }, () =>
        crearPedidoSql(sql, e.cliente, [{ product_id: e.producto, quantity: '0.250' }]),
      ),
    );
    expect(rs.every((r) => !esError(r))).toBe(true);
    const [fila] = await sql<{ n: string }[]>`select count(distinct code) as n from orders`;
    expect(Number(fila!.n)).toBe(20);
  });

  it('el código aparece en el detalle de la auditoría PEDIDO_CREADO', async () => {
    const e = await escenario();
    const r = (await crearPedidoSql(sql, e.cliente, [
      { product_id: e.producto, quantity: '1.000' },
    ])) as ResultadoPedido;
    const [pedido] = await sql<
      { code: string }[]
    >`select code from orders where id = ${r.order_id}`;
    const [audit] = await sql<{ details: { codigo?: string } }[]>`
      select details from audit_log where action = 'PEDIDO_CREADO' and entity_id = ${r.order_id}`;
    expect(audit!.details.codigo).toBe(pedido!.code);
  });

  it('el subpedido copia el sector del puesto y los tiempos se llenan en cada transición', async () => {
    const e = await escenario();
    const r = (await crearPedidoSql(sql, e.cliente, [
      { product_id: e.producto, quantity: '1.000' },
    ])) as ResultadoPedido;
    const [sector] = await sql<{ name: string }[]>`
      select se.name from stalls s join sectors se on se.id = s.sector_id where s.id = ${e.puesto.id}`;
    const leer = () =>
      sql<
        {
          id: string;
          stall_sector_name: string;
          accepted_at: Date | null;
          ready_at: Date | null;
          picked_up_at: Date | null;
        }[]
      >`select id, stall_sector_name, accepted_at, ready_at, picked_up_at from sub_orders
        where order_id = ${r.order_id}`;
    const [sub0] = await leer();
    expect(sub0!.stall_sector_name).toBe(sector!.name);
    expect(sub0!.accepted_at).toBeNull();

    await sql`update orders set payment_status = 'PAGADO', paid_at = now(), shipping_cents = 500,
                     payment_expires_at = now() where id = ${r.order_id}`;
    const acepta = await cambiarEstadoSql(
      sql,
      sub0!.id,
      e.puesto.comercianteId,
      'COMERCIANTE',
      'ACEPTAR',
    );
    expect(esError(acepta)).toBe(false);
    const [sub1] = await leer();
    expect(sub1!.accepted_at).not.toBeNull();
    expect(sub1!.ready_at).toBeNull();
    const listo = await cambiarEstadoSql(
      sql,
      sub0!.id,
      e.puesto.comercianteId,
      'COMERCIANTE',
      'MARCAR_LISTO',
    );
    expect(esError(listo)).toBe(false);
    const [sub2] = await leer();
    expect(sub2!.ready_at).not.toBeNull();
    expect(sub2!.ready_at!.getTime()).toBeGreaterThanOrEqual(sub2!.accepted_at!.getTime());
  });
});
