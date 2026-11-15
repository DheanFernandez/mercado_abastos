import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import postgres, { type TransactionSql } from 'postgres';

/**
 * T018 (specs 005+006): verificación de `crear_pedido` y `cambiar_estado_subpedido` contra la BD REAL de
 * Supabase, SIN dejar nada en remoto: todo ocurre dentro de una transacción que termina SIEMPRE en
 * ROLLBACK (incluida la migración, si aún no está aplicada). Comprueba extensiones, la función de
 * normalización, privilegios de anon/authenticated/service_role, un pedido completo y un rechazo con
 * devolución de stock.
 *
 * Lee SUPABASE_DB_URL de .env.supabase (raíz del repo, ignorado por git; también acepta
 * apps/api/.env.supabase). Nunca imprime valores de variables ni la cadena de conexión: solo OK/FALLO.
 *
 *   pnpm --filter api pedidos:verificar
 */

const raiz = fileURLToPath(new URL('../../../../', import.meta.url));
const candidatos = [`${raiz}.env.supabase`, `${raiz}apps/api/.env.supabase`];
const archivo = candidatos.find((c) => {
  if (!existsSync(c)) return false;
  process.loadEnvFile(c);
  return Boolean(process.env.SUPABASE_DB_URL);
});
const urlBd = process.env.SUPABASE_DB_URL;
if (!archivo || !urlBd) {
  console.error('Falta SUPABASE_DB_URL en .env.supabase (raíz del repo o apps/api).');
  process.exit(2);
}

const resultados: { paso: string; ok: boolean }[] = [];
const paso = (nombre: string, ok: boolean, detalle?: string) => {
  resultados.push({ paso: nombre, ok });
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
};

class Rollback extends Error {}

const FIRMA_CREAR = 'public.crear_pedido(uuid,uuid,jsonb,jsonb)';
const FIRMA_ESTADO = 'public.cambiar_estado_subpedido(uuid,uuid,text,text,text,jsonb,uuid)';

async function ultimaMigracion(): Promise<string> {
  const dir = `${raiz}supabase/migrations`;
  const archivos = (await readdir(dir)).filter((a) => a.endsWith('marketplace_pedidos.sql'));
  if (archivos.length !== 1) throw new Error('No encuentro la migración marketplace_pedidos.');
  return readFile(`${dir}/${archivos[0]}`, 'utf8');
}

async function verificar(tx: TransactionSql): Promise<void> {
  const [{ version }] = await tx<
    { version: string }[]
  >`select current_setting('server_version') as version`;
  paso('Conexión a PostgreSQL real', true, `servidor ${version}`);

  const roles = await tx<{ rolname: string }[]>`
    select rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role')`;
  paso(
    'Roles de Supabase presentes (anon, authenticated, service_role)',
    roles.length === 3,
    `${roles.length}/3`,
  );

  const disponibles = await tx<{ name: string }[]>`
    select name from pg_available_extensions where name in ('unaccent', 'pg_trgm')`;
  paso(
    'Extensiones unaccent y pg_trgm disponibles en el servidor',
    disponibles.length === 2,
    disponibles.map((d) => d.name).join(', '),
  );

  const [{ ya }] = await tx<
    { ya: boolean }[]
  >`select to_regprocedure(${FIRMA_CREAR}) is not null as ya`;
  if (ya) {
    paso('La migración ya estaba aplicada en remoto', true, 'se verifica sin reaplicarla');
  } else {
    await tx.unsafe(await ultimaMigracion());
    paso('Migración marketplace_pedidos aplicada dentro de la transacción', true);
  }

  const ext = await tx<{ extname: string; esquema: string }[]>`
    select e.extname, n.nspname as esquema from pg_extension e join pg_namespace n on n.oid = e.extnamespace
     where e.extname in ('unaccent', 'pg_trgm')`;
  paso(
    'unaccent y pg_trgm instaladas en el esquema "extensions"',
    ext.length === 2 && ext.every((e) => e.esquema === 'extensions'),
    ext.map((e) => `${e.extname}@${e.esquema}`).join(', '),
  );

  const [{ n }] = await tx<{ n: string }[]>`select normalizar_busqueda('PLÁTANO Ñandú') as n`;
  paso('normalizar_busqueda quita mayúsculas y tildes', n === 'platano nandu', n);

  const privilegios = await tx<{ rol: string; crear: boolean; estado: boolean; vista: boolean }[]>`
    select r.rol,
           has_function_privilege(r.rol, ${FIRMA_CREAR}, 'EXECUTE') as crear,
           has_function_privilege(r.rol, ${FIRMA_ESTADO}, 'EXECUTE') as estado,
           has_table_privilege(r.rol, 'public.v_puestos_publicos', 'SELECT') as vista
      from (values ('anon'), ('authenticated'), ('service_role')) as r(rol)`;
  for (const p of privilegios) {
    if (p.rol === 'service_role') {
      paso(
        'service_role puede ejecutar crear_pedido y cambiar_estado_subpedido',
        p.crear && p.estado,
      );
    } else {
      paso(
        `${p.rol} NO puede ejecutar las funciones ni leer la vista`,
        !p.crear && !p.estado && !p.vista,
      );
    }
  }

  // Datos temporales (se revierten con todo lo demás).
  const sufijo = randomUUID().slice(0, 8);
  const [cliente] = await tx<{ id: string }[]>`
    insert into users (email, name, phone, role, status, password_hash, created_via)
    values (${`verif-c-${sufijo}@example.com`}, 'Cliente Verificación', '987654321', 'CLIENTE', 'ACTIVA', 'h', 'AUTORREGISTRO')
    returning id`;
  const [comerciante] = await tx<{ id: string }[]>`
    insert into users (email, name, phone, role, status, password_hash, created_via)
    values (${`verif-m-${sufijo}@example.com`}, 'Comerciante Verificación', '987654321', 'COMERCIANTE', 'ACTIVA', 'h', 'ADMIN')
    returning id`;
  const [sector] = await tx<{ id: string }[]>`
    insert into sectors (name) values (${`Verif ${sufijo}`}) returning id`;
  const [puesto] = await tx<{ id: string }[]>`
    insert into stalls (code, sector_id, number, status, merchant_id)
    values (${`V-${sufijo.toUpperCase()}`}, ${sector!.id}, '1', 'ACTIVO', ${comerciante!.id}) returning id`;
  await tx`insert into stores (stall_id, name, hours)
           values (${puesto!.id}, 'Tienda de verificación', ${tx.json([1, 2, 3, 4, 5, 6, 7])})`;
  const [categoria] = await tx<{ id: string }[]>`
    insert into categories (name) values (${`Verif ${sufijo}`}) returning id`;
  const [producto] = await tx<{ id: string; search_name: string }[]>`
    insert into products (stall_id, category_id, name, sale_mode, presentation, price_cents, stock)
    values (${puesto!.id}, ${categoria!.id}, 'Plátano de seda', 'POR_KILO', 'kg', 350, '10.000')
    returning id, search_name`;
  paso(
    'products.search_name se calcula en la inserción',
    producto!.search_name === 'platano de seda',
  );

  const [{ visibles }] = await tx<{ visibles: string }[]>`
    select count(*) as visibles from v_puestos_publicos where stall_id = ${puesto!.id}`;
  paso('La vista v_puestos_publicos muestra el puesto activo', Number(visibles) === 1);

  const clave = randomUUID();
  const items = tx.json([{ product_id: producto!.id, quantity: '0.250' }]);
  const [{ r }] = await tx<{ r: { order_id: string; reutilizado: boolean } }[]>`
    select crear_pedido(${cliente!.id}::uuid, ${clave}::uuid, ${items}::jsonb, '{}'::jsonb) as r`;
  const [pedido] = await tx<
    { total_cents: string }[]
  >`select total_cents from orders where id = ${r.order_id}`;
  paso(
    'crear_pedido crea el pedido con el total recalculado (350 × 0,25 = 88)',
    Number(pedido!.total_cents) === 88,
  );
  const [{ stock }] = await tx<
    { stock: string }[]
  >`select stock from products where id = ${producto!.id}`;
  paso('crear_pedido descuenta el stock (10,000 → 9,750)', stock === '9.750', stock);

  const [{ r: otra }] = await tx<{ r: { order_id: string; reutilizado: boolean } }[]>`
    select crear_pedido(${cliente!.id}::uuid, ${clave}::uuid, ${items}::jsonb, '{}'::jsonb) as r`;
  paso(
    'Idempotencia: la misma clave devuelve el mismo pedido sin descontar',
    otra.reutilizado && otra.order_id === r.order_id,
  );

  await tx`savepoint antes_de_exceso`;
  let codigo = '';
  try {
    await tx`select crear_pedido(${cliente!.id}::uuid, ${randomUUID()}::uuid,
             ${tx.json([{ product_id: producto!.id, quantity: '50' }])}::jsonb, '{}'::jsonb)`;
  } catch (error) {
    codigo = (error as { message?: string }).message ?? '';
  }
  await tx`rollback to savepoint antes_de_exceso`;
  paso('Stock insuficiente lanza STOCK_INSUFICIENTE', codigo === 'STOCK_INSUFICIENTE', codigo);

  const [sub] = await tx<
    { id: string }[]
  >`select id from sub_orders where order_id = ${r.order_id}`;
  const [{ e }] = await tx<{ e: { estado: string } }[]>`
    select cambiar_estado_subpedido(${sub!.id}::uuid, ${comerciante!.id}::uuid, 'COMERCIANTE', 'RECHAZAR',
                                    'Producto no disponible', '{}'::jsonb, null::uuid) as e`;
  const [{ stock: tras }] = await tx<
    { stock: string }[]
  >`select stock from products where id = ${producto!.id}`;
  paso(
    'Rechazar devuelve el stock (9,750 → 10,000) en la misma transacción',
    e.estado === 'RECHAZADO' && tras === '10.000',
    tras,
  );

  const [{ acciones }] = await tx<{ acciones: string }[]>`
    select string_agg(distinct action, ',' order by action) as acciones from audit_log
     where action in ('PEDIDO_CREADO', 'STOCK_DESCONTADO', 'SUBPEDIDO_RECHAZADO', 'STOCK_DEVUELTO')
       and (entity_id = ${r.order_id} or entity_id = ${sub!.id} or entity_id = ${producto!.id})`;
  paso(
    'La auditoría escrita desde SQL cumple el CHECK de 48 acciones',
    acciones === 'PEDIDO_CREADO,STOCK_DESCONTADO,STOCK_DEVUELTO,SUBPEDIDO_RECHAZADO',
    acciones,
  );

  throw new Rollback('fin de la verificación');
}

const sql = postgres(urlBd, { max: 1, connect_timeout: 15, onnotice: () => {}, prepare: false });
try {
  try {
    await sql.begin(verificar);
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  // Comprobación posterior al ROLLBACK: nada de lo creado queda en remoto.
  const [{ rastros }] = await sql<{ rastros: string }[]>`
    select count(*) as rastros from users where email like 'verif-%@example.com'`;
  paso('Tras el ROLLBACK no queda ningún dato de la verificación', Number(rastros) === 0);
} catch (error) {
  const mensaje = error instanceof Error ? error.message || error.name : String(error);
  paso('Ejecución de la verificación', false, mensaje.slice(0, 300));
} finally {
  await sql.end({ timeout: 5 });
}

const fallos = resultados.filter((r) => !r.ok).length;
console.log(
  fallos === 0
    ? `\nTodo OK (${resultados.length} comprobaciones).`
    : `\n${fallos} comprobaciones FALLARON.`,
);
process.exit(fallos === 0 ? 0 : 1);
