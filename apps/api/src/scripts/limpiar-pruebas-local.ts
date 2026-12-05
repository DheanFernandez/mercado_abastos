import { Redis } from 'ioredis';
import postgres from 'postgres';
import { redactSecrets } from '../common/redact.js';
import { exigirBdLocal } from './entorno-local.js';

// `pnpm dev:db:clean-tests`: borra de la BD LOCAL de desarrollo los datos que dejan las pruebas e2e del navegador,
// reconocidos SOLO por patrón de nombre. Nunca toca la semilla (admin@mercado.local, comerciante#@mercado.local,
// cliente#@mercado.local, los sectores, puestos, categorías y productos de `pnpm dev:seed-*`).
//
//   usuarios   e2e-<tipo>-<número>@mail.com
//   sectores   «Sector A|B|cat|e2e <número>»
//   categorías «Frutas e2e <número>» y «Frutas pedidos <número>»
//   puestos    los de esos sectores o con comerciante de prueba
//   productos  los de esos puestos o categorías · pedidos de clientes de prueba o con esos puestos
//
// `stock_movements` y `audit_log` son de solo inserción (triggers); como esta BD es local y desechable, la limpieza
// desactiva los triggers de la transacción con `session_replication_role = replica` y borra en orden de dependencias.
const url = exigirBdLocal('dev:db:clean-tests');
const db = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });

const EMAIL = '^e2e-[a-z-]+-[0-9]+@mail\.com$';
const SECTOR = '^Sector (A|B|cat|e2e) [0-9]+$';
const CATEGORIA = '^Frutas (e2e|pedidos) [0-9]+$';

try {
  const contar = await db.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = 'replica'");
    await tx.unsafe(`
      create temp table t_users on commit drop as select id from users where email ~ '${EMAIL}';
      create temp table t_cats on commit drop as select id from categories where name ~ '${CATEGORIA}';
      create temp table t_stalls on commit drop as
        select id from stalls
         where sector_id in (select id from sectors where name ~ '${SECTOR}')
            or merchant_id in (select id from t_users);
      create temp table t_prods on commit drop as
        select id from products
         where stall_id in (select id from t_stalls) or category_id in (select id from t_cats);
      create temp table t_orders on commit drop as
        select id from orders where customer_id in (select id from t_users)
        union
        select order_id from sub_orders where stall_id in (select id from t_stalls);
      create temp table t_subs on commit drop as select id from sub_orders where order_id in (select id from t_orders);
    `);
    const n = async (tabla: string): Promise<number> =>
      Number((await tx.unsafe(`select count(*) as n from ${tabla}`))[0]!.n);
    const resumen = {
      usuarios: await n('t_users'),
      puestos: await n('t_stalls'),
      productos: await n('t_prods'),
      pedidos: await n('t_orders'),
      categorias: await n('t_cats'),
    };
    await tx.unsafe(`
      delete from refunds where order_id in (select id from t_orders);
      delete from settlements where order_id in (select id from t_orders);
      delete from payments where order_id in (select id from t_orders);
      delete from stock_movements where product_id in (select id from t_prods) or sub_order_id in (select id from t_subs);
      delete from order_items where sub_order_id in (select id from t_subs) or product_id in (select id from t_prods);
      delete from sub_orders where id in (select id from t_subs);
      delete from orders where id in (select id from t_orders);
      delete from product_images where product_id in (select id from t_prods);
      delete from products where id in (select id from t_prods);
      delete from stores where stall_id in (select id from t_stalls);
      delete from stall_assignments where stall_id in (select id from t_stalls) or merchant_id in (select id from t_users);
      delete from stall_status_log where stall_id in (select id from t_stalls);
      delete from stalls where id in (select id from t_stalls);
      delete from sectors where name ~ '${SECTOR}' and id not in (select sector_id from stalls);
      delete from categories where id in (select id from t_cats);
      delete from auth_refresh_tokens where session_id in (select id from auth_sessions where user_id in (select id from t_users));
      delete from auth_sessions where user_id in (select id from t_users);
      delete from auth_one_time_tokens where user_id in (select id from t_users);
      delete from account_status_log where user_id in (select id from t_users);
      delete from users where id in (select id from t_users);
    `);
    return resumen;
  });
  console.log(
    `Limpieza local: ${contar.usuarios} usuarios, ${contar.puestos} puestos, ${contar.productos} productos, ` +
      `${contar.pedidos} pedidos y ${contar.categorias} categorías de prueba borrados.`,
  );
  // La caché pública del catálogo (60 s) seguiría mostrando lo borrado: se vacía (solo claves `cat:*`).
  if (process.env.REDIS_URL) {
    const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
    try {
      await redis.connect();
      const claves = await redis.keys('cat:*');
      if (claves.length > 0) await redis.del(...claves);
    } catch {
      // Redis solo acelera: sin él no hay caché que vaciar.
    } finally {
      redis.disconnect();
    }
  }
} catch (error) {
  console.error(
    redactSecrets(error instanceof Error ? error.message || error.name : String(error)),
  );
  process.exitCode = 1;
} finally {
  await db.end();
}
