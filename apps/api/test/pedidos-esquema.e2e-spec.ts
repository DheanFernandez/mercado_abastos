import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import postgres from 'postgres';
import { ACCIONES_AUDITORIA } from '@mercado/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { aplicarMigraciones } from '../src/database/migraciones.js';
import {
  conectar,
  crearPedidoSql,
  esError,
  insertarCategoria,
  insertarProducto,
  insertarPuesto,
  insertarUsuario,
} from './setup/pedidos-sql.js';

// Restricciones y objetos de la migración de las specs 005+006 (principio IV, data-model.md), comprobados
// con SQL directo sobre la BD de pruebas a la que el globalSetup aplicó las migraciones.

const sql = conectar();
const MIGRACIONES = resolve(__dirname, '../../../supabase/migrations');
const TABLAS = ['orders', 'sub_orders', 'order_items', 'stock_movements'];
const FUNCIONES_INTERNAS = [
  'auditar_desde_sql',
  'inventario_descontar',
  'inventario_devolver',
  'crear_pedido',
  'cambiar_estado_subpedido',
];

async function pedidoBase() {
  const categoria = await insertarCategoria(sql);
  const cliente = await insertarUsuario(sql, 'CLIENTE');
  const puesto = await insertarPuesto(sql);
  const producto = await insertarProducto(sql, puesto.id, categoria, { stock: '10.000' });
  const r = await crearPedidoSql(sql, cliente, [{ product_id: producto, quantity: '1' }]);
  if (esError(r)) throw new Error(r.codigo);
  const [sub] = await sql<
    { id: string }[]
  >`select id from sub_orders where order_id = ${r.order_id}`;
  return { categoria, cliente, puesto, producto, pedido: r.order_id, sub: sub!.id };
}

describe('esquema de las specs 005+006', () => {
  beforeEach(async () => {
    await sql.unsafe(
      'truncate order_items, sub_orders, orders, stock_movements, product_images, products, categories, stores, stalls, sectors, users cascade',
    );
  });
  afterAll(async () => {
    await sql.end();
  });

  it('Principio III las cuatro tablas nuevas tienen RLS activado y ninguna política', async () => {
    const filas = await sql<{ relname: string; relrowsecurity: boolean }[]>`
      select relname, relrowsecurity from pg_class
      where relname in ${sql(TABLAS)} and relkind = 'r'`;
    expect(filas).toHaveLength(4);
    expect(filas.every((f) => f.relrowsecurity)).toBe(true);
    expect(await sql`select 1 from pg_policies where tablename in ${sql(TABLAS)}`).toHaveLength(0);
  });

  it('FR-015 payment_status solo admite los 7 estados de pago (spec 008) y delivery_method solo RECOJO', async () => {
    const e = await pedidoBase();
    await expect(
      sql`update orders set payment_status = 'OTRO', payment_expires_at = now() where id = ${e.pedido}`,
    ).rejects.toThrow('orders_payment_status_valido');
    await expect(
      sql`update orders set delivery_method = 'DELIVERY' where id = ${e.pedido}`,
    ).rejects.toThrow('orders_delivery_method_valido');
    const [fila] =
      await sql`select payment_status, delivery_method from orders where id = ${e.pedido}`;
    expect(fila).toMatchObject({ payment_status: 'NO_APLICA', delivery_method: 'RECOJO' });
  });

  it('FR-016 el estado del subpedido es uno de los 6 y el motivo existe solo en RECHAZADO', async () => {
    const e = await pedidoBase();
    await expect(
      sql`update sub_orders set status = 'EXTRAVIADO' where id = ${e.sub}`,
    ).rejects.toThrow('sub_orders_status_valido');
    await expect(
      sql`update sub_orders set status = 'RECHAZADO' where id = ${e.sub}`,
    ).rejects.toThrow('sub_orders_reason_por_estado');
    await expect(
      sql`update sub_orders set reason = 'motivo suelto' where id = ${e.sub}`,
    ).rejects.toThrow('sub_orders_reason_por_estado');
    await expect(
      sql`update sub_orders set status = 'RECHAZADO', reason = 'no' where id = ${e.sub}`,
    ).rejects.toThrow('sub_orders_reason_longitud');
    await sql`update sub_orders set status = 'RECHAZADO', reason = 'Sin producto' where id = ${e.sub}`;
  });

  it('FR-011 un solo subpedido por puesto, un solo ítem por producto y un solo pedido por clave', async () => {
    const e = await pedidoBase();
    await expect(
      sql`insert into sub_orders (order_id, stall_id, stall_code, stall_name, subtotal_cents)
          values (${e.pedido}, ${e.puesto.id}, 'X', 'X', 100)`,
    ).rejects.toThrow('sub_orders_order_stall_uidx');
    await expect(
      sql`insert into order_items (sub_order_id, product_id, product_name, sale_mode, unit_price_cents, quantity, subtotal_cents)
          values (${e.sub}, ${e.producto}, 'x', 'POR_KILO', 100, '1', 100)`,
    ).rejects.toThrow('order_items_sub_order_product_uidx');
    const [orden] = await sql<{ idempotency_key: string }[]>`
      select idempotency_key from orders where id = ${e.pedido}`;
    await expect(
      sql`insert into orders (customer_id, customer_name, total_cents, idempotency_key, request_hash)
          values (${e.cliente}, 'x', 100, ${orden!.idempotency_key}, 'h')`,
    ).rejects.toThrow('orders_idempotencia_uidx');
  });

  it('FR-008 la BD rechaza cantidades de ítem fuera de las reglas por modo y subtotales no positivos', async () => {
    const e = await pedidoBase();
    const insertar = (modo: string, cantidad: string, subtotal = 100) =>
      sql`insert into order_items (sub_order_id, product_id, product_name, sale_mode, unit_price_cents, quantity, subtotal_cents)
          values (${e.sub}, ${randomUUID()}, 'x', ${modo}, 100, ${cantidad}, ${subtotal})`;
    // El FK al producto falla después del CHECK; lo que se comprueba es qué CHECK salta primero.
    await expect(insertar('POR_UNIDAD', '1.5')).rejects.toThrow('order_items_quantity_por_modo');
    await expect(insertar('POR_KILO', '0.1')).rejects.toThrow('order_items_quantity_por_modo');
    await expect(insertar('POR_KILO', '0.3')).rejects.toThrow('order_items_quantity_por_modo');
    await expect(insertar('POR_KILO', '0')).rejects.toThrow(
      /order_items_quantity_(positiva|por_modo)/,
    );
    await expect(insertar('POR_KILO', '1', 0)).rejects.toThrow('order_items_subtotal_positivo');
    await expect(insertar('OTRO', '1')).rejects.toThrow(
      /order_items_(sale_mode_valido|quantity_por_modo)/,
    );
  });

  it('RB-03 stock_movements: coherencia antes/después, stock_after >= 0 y solo inserción', async () => {
    const e = await pedidoBase();
    const insertar = (tipo: string, cantidad: string, antes: string, despues: string) =>
      sql`insert into stock_movements (product_id, type, quantity, stock_before, stock_after, reason)
          values (${e.producto}, ${tipo}, ${cantidad}, ${antes}, ${despues}, 'prueba')`;
    await expect(insertar('DESCUENTO', '1', '5', '3')).rejects.toThrow('stock_movements_coherente');
    await expect(insertar('DEVOLUCION', '1', '5', '4')).rejects.toThrow(
      'stock_movements_coherente',
    );
    await expect(insertar('DESCUENTO', '5', '4', '-1')).rejects.toThrow(
      'stock_movements_after_no_negativo',
    );
    await expect(insertar('AJUSTE', '1', '5', '6')).rejects.toThrow(
      /stock_movements_(type_valido|coherente)/,
    );
    await insertar('DESCUENTO', '1', '5', '4');
    await expect(sql`update stock_movements set reason = 'otro'`).rejects.toThrow(
      'stock_movements es de solo inserción',
    );
    await expect(sql`delete from stock_movements`).rejects.toThrow(
      'stock_movements es de solo inserción',
    );
  });

  it('FR-025 el CHECK de auditoría admite las 62 acciones y rechaza otra', async () => {
    expect(ACCIONES_AUDITORIA).toHaveLength(62);
    const [{ def }] = await sql<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'audit_log_action_valida'`;
    for (const accion of ACCIONES_AUDITORIA) expect(def, accion).toContain(`'${accion}'`);
    expect(def.match(/'[A-Z_]+'::text/g)).toHaveLength(62);
    await expect(
      sql`insert into audit_log (action, entity_type, entity_id, result) values ('NO_EXISTE', 'X', 'x', 'OK')`,
    ).rejects.toThrow('audit_log_action_valida');
  });

  it('FR-002 normalizar_busqueda quita mayúsculas y tildes y search_name se calcula sola', async () => {
    const [{ n }] = await sql<
      { n: string }[]
    >`select normalizar_busqueda('PLÁTANO Ñandú Limón') as n`;
    expect(n).toBe('platano nandu limon');
    const categoria = await insertarCategoria(sql);
    const puesto = await insertarPuesto(sql);
    const id = await insertarProducto(sql, puesto.id, categoria, { name: 'Piña Golden' });
    const [fila] = await sql<
      { search_name: string }[]
    >`select search_name from products where id = ${id}`;
    expect(fila!.search_name).toBe('pina golden');
    await sql`update products set name = 'Maracuyá' where id = ${id}`;
    const [despues] = await sql<
      { search_name: string }[]
    >`select search_name from products where id = ${id}`;
    expect(despues!.search_name).toBe('maracuya');
    // El índice trigrama existe y es utilizable para subcadenas.
    expect(
      await sql`select 1 from pg_indexes where indexname = 'products_search_name_trgm_idx'`,
    ).toHaveLength(1);
  });

  it('FR-001 la vista v_puestos_publicos solo muestra puestos ACTIVO con comerciante ACTIVA', async () => {
    const visible = await insertarPuesto(sql);
    const inactivo = await insertarPuesto(sql, { estado: 'INACTIVO' });
    const suspendido = await insertarPuesto(sql, { estado: 'SUSPENDIDO' });
    const comercianteSuspendido = await insertarUsuario(sql, 'COMERCIANTE', 'SUSPENDIDA');
    const deSuspendido = await insertarPuesto(sql, { comercianteId: comercianteSuspendido });
    const filas = await sql<
      { stall_id: string; code: string; name: string; sector_name: string }[]
    >`
      select stall_id, code, name, sector_name from v_puestos_publicos
      where stall_id in ${sql([visible.id, inactivo.id, suspendido.id, deSuspendido.id])}`;
    expect(filas.map((f) => f.stall_id)).toEqual([visible.id]);
    expect(filas[0]).toMatchObject({ code: visible.code, name: visible.nombre });
    expect(filas[0]!.sector_name).toMatch(/^Sector /);
  });

  it('Principio IX ninguna función interna es ejecutable por PUBLIC (research R2)', async () => {
    const filas = await sql<{ proname: string; publico: boolean }[]>`
      select p.proname,
             exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                     where a.grantee = 0 and a.privilege_type = 'EXECUTE') as publico
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ${sql(FUNCIONES_INTERNAS)}`;
    expect(filas.map((f) => f.proname).sort()).toEqual([...FUNCIONES_INTERNAS].sort());
    expect(filas.filter((f) => f.publico)).toEqual([]);
    const seguras = await sql<{ proname: string; secdef: boolean; config: string[] | null }[]>`
      select proname, prosecdef as secdef, proconfig as config from pg_proc
       where proname in ('crear_pedido', 'cambiar_estado_subpedido')`;
    for (const f of seguras) {
      expect(f.secdef, f.proname).toBe(true);
      expect(f.config?.join(','), f.proname).toContain('search_path=public, pg_temp');
    }
  });

  it('SC-009 la migración es aditiva: los datos previos quedan intactos y search_name se rellena', async () => {
    const url = new URL(process.env.DATABASE_URL!);
    const nombre = `aditiva_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const admin = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${nombre}`);
    url.pathname = `/${nombre}`;
    const db = postgres(url.toString(), { max: 1, onnotice: () => {} });
    const antes = await mkdtemp(join(tmpdir(), 'migraciones-005-'));
    try {
      const todas = (await readdir(MIGRACIONES)).filter((a) => a.endsWith('.sql')).sort();
      // La migración de la 005 es la que se prueba; las posteriores (spec 008) no se aplican en esta prueba.
      const posicion = todas.findIndex((a) => a.includes('marketplace_pedidos'));
      expect(posicion).toBeGreaterThan(0);
      for (const archivo of todas.slice(0, posicion))
        await cp(join(MIGRACIONES, archivo), join(antes, archivo));
      await aplicarMigraciones(db, antes);

      const [usuario] = await db<{ id: string }[]>`
        insert into users (email, name, phone, role, status, password_hash, created_via)
        values ('rosa@mail.com', 'Rosa Mamani', '987654321', 'COMERCIANTE', 'ACTIVA', 'h', 'ADMIN')
        returning id`;
      const [sector] = await db<
        { id: string }[]
      >`insert into sectors (name) values ('Frutas') returning id`;
      const [puesto] = await db<{ id: string }[]>`
        insert into stalls (code, sector_id, number, status, merchant_id)
        values ('FRU-01', ${sector!.id}, '1', 'ACTIVO', ${usuario!.id}) returning id`;
      const [categoria] = await db<
        { id: string }[]
      >`insert into categories (name) values ('Frutas') returning id`;
      await db`insert into products (stall_id, category_id, name, sale_mode, presentation, price_cents, stock)
               values (${puesto!.id}, ${categoria!.id}, 'Plátano de seda', 'POR_KILO', 'kg', 350, '10.000')`;
      await db`insert into audit_log (action, actor_role, entity_type, entity_id, result, details)
               values ('STOCK_AJUSTADO', 'COMERCIANTE', 'PRODUCTO', 'x', 'OK', '{}')`;

      // Se aplican la de la 005 y las posteriores (spec 008), sin tocar los datos previos.
      expect(await aplicarMigraciones(db, MIGRACIONES)).toEqual(todas.slice(posicion));
      expect(await aplicarMigraciones(db, MIGRACIONES)).toEqual([]);

      expect(await db`select 1 from users`).toHaveLength(1);
      expect(
        await db`select 1 from stalls where code = 'FRU-01' and status = 'ACTIVO'`,
      ).toHaveLength(1);
      expect(await db`select 1 from audit_log where action = 'STOCK_AJUSTADO'`).toHaveLength(1);
      const [producto] = await db<
        { name: string; price_cents: number; stock: string; search_name: string }[]
      >`
        select name, price_cents, stock, search_name from products`;
      expect(producto).toEqual({
        name: 'Plátano de seda',
        price_cents: 350,
        stock: '10.000',
        search_name: 'platano de seda',
      });
      for (const tabla of TABLAS) {
        expect(await db.unsafe(`select 1 from ${tabla}`), tabla).toHaveLength(0);
      }
    } finally {
      await db.end();
      await admin.unsafe(`drop database ${nombre} with (force)`);
      await admin.end();
    }
  });
});
