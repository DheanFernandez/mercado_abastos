import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import postgres from 'postgres';
import { ACCIONES_AUDITORIA } from '@mercado/shared';
import { aplicarMigraciones } from '../src/database/migraciones.js';

// Restricciones de la BD de la spec 003 como red de seguridad (principio IV, data-model.md),
// comprobadas con SQL directo sobre la BD de pruebas a la que el globalSetup aplicó las migraciones.

const sql = postgres(process.env.DATABASE_URL!, { max: 2, onnotice: () => {} });
const MIGRACIONES = resolve(__dirname, '../../../supabase/migrations');
const TABLAS = ['categories', 'products', 'product_images'];

async function insertarPuesto() {
  const [sector] = await sql<{ id: string }[]>`
    insert into sectors (name) values (${`Sector ${randomUUID().slice(0, 8)}`}) returning id`;
  const [puesto] = await sql<{ id: string }[]>`
    insert into stalls (code, sector_id, number)
    values (${`P-${randomUUID().slice(0, 6).toUpperCase()}`}, ${sector!.id}, '1') returning id`;
  return puesto!.id;
}

async function insertarCategoria(nombre = `Frutas ${randomUUID().slice(0, 8)}`) {
  const [fila] = await sql<{ id: string }[]>`
    insert into categories (name) values (${nombre}) returning id`;
  return fila!.id;
}

async function insertarProducto(
  puestoId: string,
  categoriaId: string,
  datos: Record<string, unknown> = {},
) {
  const fila = {
    stall_id: puestoId,
    category_id: categoriaId,
    name: 'Plátano de seda',
    sale_mode: 'POR_KILO',
    presentation: 'kg',
    price_cents: 350,
    stock: '10.000',
    ...datos,
  };
  const [producto] = await sql<{ id: string }[]>`insert into products ${sql(fila)} returning id`;
  return producto!.id;
}

const ruta = (puestoId: string, productoId: string, ext = 'webp') =>
  `puestos/${puestoId}/productos/${productoId}/${randomUUID()}.${ext}`;

async function insertarImagen(productoId: string, path: string, position: number, primary = false) {
  await sql`insert into product_images (product_id, path, position, is_primary)
            values (${productoId}, ${path}, ${position}, ${primary})`;
}

describe('esquema de la spec 003', () => {
  beforeEach(async () => {
    await sql.unsafe(`truncate ${TABLAS.join(', ')}, stores, stalls, sectors, users cascade`);
  });

  afterAll(async () => {
    await sql.end();
  });

  it('Principio III las tres tablas de catalog tienen RLS activado', async () => {
    const filas = await sql<{ relname: string; relrowsecurity: boolean }[]>`
      select relname, relrowsecurity from pg_class
      where relname in ${sql(TABLAS)} and relkind = 'r'`;
    expect(filas).toHaveLength(3);
    expect(filas.every((f) => f.relrowsecurity)).toBe(true);
  });

  it('FR-001 el nombre de la categoría es único sin distinguir mayúsculas y llega recortado', async () => {
    await insertarCategoria('Frutas');
    await expect(insertarCategoria('FRUTAS')).rejects.toThrow('categories_name_uidx');
    await expect(insertarCategoria(' Verduras ')).rejects.toThrow('categories_name_recortado');
    await expect(insertarCategoria('A')).rejects.toThrow('categories_name_longitud');
  });

  it('FR-005 la BD rechaza un precio cero, negativo o mayor que 9 999 999', async () => {
    const puesto = await insertarPuesto();
    const categoria = await insertarCategoria();
    for (const price_cents of [0, -5, 10_000_000]) {
      await expect(insertarProducto(puesto, categoria, { price_cents })).rejects.toThrow(
        'products_price_rango',
      );
    }
    await expect(
      insertarProducto(puesto, categoria, { price_cents: 9_999_999 }),
    ).resolves.toBeTruthy();
  });

  it('FR-011 la BD rechaza stock negativo, fuera de rango o con fracción en un producto por unidad', async () => {
    const puesto = await insertarPuesto();
    const categoria = await insertarCategoria();
    await expect(insertarProducto(puesto, categoria, { stock: '-0.001' })).rejects.toThrow(
      'products_stock_no_negativo',
    );
    await expect(insertarProducto(puesto, categoria, { stock: '10000000' })).rejects.toThrow(
      /numeric field overflow/,
    );
    await expect(
      insertarProducto(puesto, categoria, { sale_mode: 'POR_UNIDAD', stock: '2.500' }),
    ).rejects.toThrow('products_stock_entero_por_unidad');
    await expect(
      insertarProducto(puesto, categoria, { sale_mode: 'POR_UNIDAD', name: 'Palta', stock: '12' }),
    ).resolves.toBeTruthy();
    await expect(
      insertarProducto(puesto, categoria, { name: 'Papaya', stock: '2.350' }),
    ).resolves.toBeTruthy();
  });

  it('FR-006 y FR-004 la BD rechaza un estado o un modo de venta desconocido', async () => {
    const puesto = await insertarPuesto();
    const categoria = await insertarCategoria();
    await expect(insertarProducto(puesto, categoria, { status: 'BORRADO' })).rejects.toThrow(
      'products_status_valido',
    );
    await expect(insertarProducto(puesto, categoria, { sale_mode: 'POR_CAJA' })).rejects.toThrow(
      'products_sale_mode_valido',
    );
  });

  it('FR-007 nombre y presentación únicos por puesto sin distinguir mayúsculas; otro puesto sí', async () => {
    const puesto = await insertarPuesto();
    const otroPuesto = await insertarPuesto();
    const categoria = await insertarCategoria();
    await insertarProducto(puesto, categoria, { name: 'Limón sutil', presentation: 'bolsa 1 kg' });
    await expect(
      insertarProducto(puesto, categoria, {
        name: 'LIMÓN SUTIL'.toLowerCase(),
        presentation: 'Bolsa 1 kg',
      }),
    ).rejects.toThrow('products_stall_nombre_uidx');
    await expect(
      insertarProducto(puesto, categoria, { name: 'Limón sutil', presentation: 'malla 2 kg' }),
    ).resolves.toBeTruthy();
    await expect(
      insertarProducto(otroPuesto, categoria, { name: 'Limón sutil', presentation: 'bolsa 1 kg' }),
    ).resolves.toBeTruthy();
  });

  it('FR-017 la BD rechaza una 4.ª imagen, una posición repetida y una segunda principal', async () => {
    const puesto = await insertarPuesto();
    const categoria = await insertarCategoria();
    const producto = await insertarProducto(puesto, categoria);
    await insertarImagen(producto, ruta(puesto, producto), 1, true);
    await insertarImagen(producto, ruta(puesto, producto), 2);
    await insertarImagen(producto, ruta(puesto, producto), 3);
    await expect(insertarImagen(producto, ruta(puesto, producto), 4)).rejects.toThrow(
      'product_images_position_rango',
    );
    await expect(insertarImagen(producto, ruta(puesto, producto), 2)).rejects.toThrow(
      'product_images_product_position_uidx',
    );
    await sql`delete from product_images where product_id = ${producto} and position = 3`;
    await expect(insertarImagen(producto, ruta(puesto, producto), 3, true)).rejects.toThrow(
      'product_images_principal_uidx',
    );
  });

  it('FR-016 la ruta de la imagen es única y tiene el formato puestos/{puesto}/productos/{producto}/{uuid}.ext', async () => {
    const puesto = await insertarPuesto();
    const categoria = await insertarCategoria();
    const producto = await insertarProducto(puesto, categoria);
    const path = ruta(puesto, producto, 'jpg');
    await insertarImagen(producto, path, 1, true);
    await expect(insertarImagen(producto, path, 2)).rejects.toThrow('product_images_path_uidx');
    for (const malo of [
      `puestos/${puesto}/productos/${producto}/../x.webp`,
      `puestos/${puesto}/productos/${producto}/${randomUUID()}.gif`,
      `otro/${puesto}/productos/${producto}/${randomUUID()}.webp`,
      `puestos/${puesto}/tienda/${randomUUID()}.webp`,
      `puestos/${puesto}/productos/${producto}/${randomUUID().toUpperCase()}.webp`,
    ]) {
      await expect(insertarImagen(producto, malo, 3)).rejects.toThrow(
        'product_images_path_formato',
      );
    }
  });

  it('Principio IV un producto exige puesto y categoría existentes y no se borran con producto', async () => {
    const puesto = await insertarPuesto();
    const categoria = await insertarCategoria();
    await expect(insertarProducto(randomUUID(), categoria)).rejects.toThrow('products_stall_id');
    await expect(insertarProducto(puesto, randomUUID())).rejects.toThrow('products_category_id');
    await insertarProducto(puesto, categoria);
    await expect(sql`delete from categories where id = ${categoria}`).rejects.toThrow(
      'products_category_id',
    );
    await expect(sql`delete from stalls where id = ${puesto}`).rejects.toThrow('products_stall_id');
  });

  // Las specs 005+006 ampliaron la lista de 40 a 48 acciones y la spec 008 a 62 y la spec 009 a 70 y la spec 011 a 71 (las 40 de la 003 se siguen admitiendo).
  it('FR-026 el CHECK de auditoría admite las 40 acciones de la 003 (y las 22 posteriores) y rechaza otra', async () => {
    expect(ACCIONES_AUDITORIA).toHaveLength(71);
    for (const action of ACCIONES_AUDITORIA) {
      await sql`insert into audit_log (action, actor_role, entity_type, entity_id, result, details)
                values (${action}, 'SISTEMA', 'PRUEBA', 'x', 'OK', '{}')`.catch((error: Error) => {
        // Solo nos interesa que no falle el CHECK de acciones (otras columnas pueden exigir más datos).
        expect(error.message).not.toContain('audit_log_action_valida');
      });
    }
    await expect(
      sql`insert into audit_log (action, actor_role, entity_type, entity_id, result, details)
          values ('ACCION_INVENTADA', 'SISTEMA', 'PRUEBA', 'x', 'OK', '{}')`,
    ).rejects.toThrow('audit_log_action_valida');
    const [definicion] = await sql<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'audit_log_action_valida'`;
    for (const accion of ACCIONES_AUDITORIA) expect(definicion!.def).toContain(`'${accion}'`);
  });

  it('Storage el bloque de Storage se omite en una BD sin esquema storage', async () => {
    const [{ existe }] = await sql<{ existe: string | null }[]>`
      select to_regclass('storage.buckets')::text as existe`;
    expect(existe).toBeNull();
  });

  it('SC-009 FR-028 la migración es aditiva: los datos previos quedan intactos', async () => {
    const url = new URL(process.env.DATABASE_URL!);
    const nombre = `aditiva_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const admin = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${nombre}`);
    url.pathname = `/${nombre}`;
    const db = postgres(url.toString(), { max: 1, onnotice: () => {} });
    const antes = await mkdtemp(join(tmpdir(), 'migraciones-003-'));
    try {
      const todas = (await readdir(MIGRACIONES)).filter((a) => a.endsWith('.sql')).sort();
      // La spec 003 aportó su migración; las posteriores (005+006) se aplican después, en orden.
      const posicion = todas.findIndex((a) => a.includes('productos_inventario'));
      const nueva = todas[posicion]!;
      const posteriores = todas.slice(posicion + 1);
      expect(nueva).toContain('productos_inventario');
      for (const archivo of todas.slice(0, posicion)) {
        await cp(join(MIGRACIONES, archivo), join(antes, archivo));
      }
      await aplicarMigraciones(db, antes);

      const [usuario] = await db<{ id: string }[]>`
        insert into users (email, name, phone, role, status, created_via)
        values ('rosa@mail.com', 'Rosa Mamani', '987654321', 'COMERCIANTE', 'PENDIENTE_ACTIVACION', 'ADMIN')
        returning id`;
      const [sector] = await db<{ id: string }[]>`
        insert into sectors (name) values ('Frutas') returning id`;
      for (const code of ['FRU-01', 'FRU-02']) {
        await db`insert into stalls (code, sector_id, number, status, merchant_id)
                 values (${code}, ${sector!.id}, ${code.slice(-1)}, 'ACTIVO', ${usuario!.id})`;
      }
      await db`insert into audit_log (action, actor_role, entity_type, entity_id, result, details)
               values ('PUESTO_CREADO', 'ADMIN', 'PUESTO', 'x', 'OK', '{}')`;

      const aplicadas = await aplicarMigraciones(db, MIGRACIONES);
      expect(aplicadas).toEqual([nueva, ...posteriores]);
      expect(await aplicarMigraciones(db, MIGRACIONES)).toEqual([]);

      const puestos = await db<{ code: string; status: string }[]>`
        select code, status from stalls order by code`;
      expect(puestos).toEqual([
        { code: 'FRU-01', status: 'ACTIVO' },
        { code: 'FRU-02', status: 'ACTIVO' },
      ]);
      expect(await db`select 1 from users`).toHaveLength(1);
      expect(await db`select 1 from sectors where name = 'Frutas'`).toHaveLength(1);
      expect(await db`select 1 from audit_log where action = 'PUESTO_CREADO'`).toHaveLength(1);
      expect(await db`select 1 from products`).toHaveLength(0);
    } finally {
      await db.end();
      await admin.unsafe(`drop database ${nombre} with (force)`);
      await admin.end();
      await rm(antes, { recursive: true, force: true });
    }
  });
});
