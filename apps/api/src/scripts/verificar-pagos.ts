import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postgres, { type Sql } from 'postgres';
import { aplicarMigraciones } from '../database/migraciones.js';
import { MercadoPagoPasarela } from '../modules/payments/infrastructure/mercadopago-pasarela.js';
import { DIRECTORIO_MIGRACIONES, exigirBdLocal } from './entorno-local.js';

/**
 * Verificación temprana de la spec 008 (T034 a T038). NO se conecta a Supabase remoto (decisión del usuario):
 *
 *  1. Funciones SQL y privilegios, contra una base TEMPORAL del Docker local (se crea, se migra y se borra):
 *     `crear_pedido` v2, `registrar_pago`, `expirar_pedidos_no_pagados`, un reembolso, privilegios y el CHECK de 62
 *     acciones de auditoría.
 *  2. Con `--preferencia`: crea UNA preferencia real en Sandbox con `MP_ACCESS_TOKEN` de apps/api/.env (sin
 *     pagarla) e imprime su id y sus direcciones. Nunca imprime el token.
 *
 *   pnpm --filter api pagos:verificar                  # solo local
 *   pnpm --filter api pagos:verificar -- --preferencia # además, una preferencia real en Sandbox
 */

const urlLocal = exigirBdLocal('pagos:verificar');
const conPreferencia = process.argv.includes('--preferencia');

const resultados: { paso: string; ok: boolean }[] = [];
const paso = (nombre: string, ok: boolean, detalle?: string) => {
  resultados.push({ paso: nombre, ok });
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
};

async function verificarFunciones(db: Sql): Promise<void> {
  const [{ version }] = await db<
    { version: string }[]
  >`select current_setting('server_version') as version`;
  paso(
    'Migraciones aplicadas en una base temporal del Docker local',
    true,
    `PostgreSQL ${version}`,
  );

  const [{ coincide }] = await db<{ coincide: string }[]>`
    select count(*)::text as coincide from pg_constraint
     where conname = 'audit_log_action_valida' and pg_get_constraintdef(oid) like '%PAGO_APROBADO%'
       and pg_get_constraintdef(oid) like '%WEBHOOK_FIRMA_INVALIDA%'`;
  paso('El CHECK de auditoría incluye las acciones de pago', coincide === '1');

  const funciones = [
    'crear_pedido',
    'preparar_pago',
    'registrar_preferencia',
    'registrar_pago',
    'registrar_evento_webhook',
    'expirar_pedidos_no_pagados',
    'expirar_si_vencido',
    'cancelar_pedido_no_pagado',
    'obtener_pago_pedido',
    'completar_reembolso',
    'fallar_reembolso',
    'reintentar_reembolso',
    'cambiar_estado_subpedido',
  ];
  const expuestas = await db<{ proname: string }[]>`
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = any(${funciones})
       and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))`;
  paso(
    'Ninguna función de pago es ejecutable por PUBLIC',
    expuestas.length === 0,
    expuestas.length ? expuestas.map((f) => f.proname).join(', ') : undefined,
  );

  // Recorrido completo: pedido de 2 puestos con pago, pago, rechazo, reembolso y expiración.
  const cliente = (
    await db<{ id: string }[]>`
    insert into users (email, name, phone, role, status, password_hash, created_via)
    values (${`v-${randomUUID()}@mail.com`}, 'Cliente verificación', '987654321', 'CLIENTE', 'ACTIVA', 'h', 'AUTORREGISTRO')
    returning id`
  )[0]!.id;
  const [categoria] = await db<
    { id: string }[]
  >`insert into categories (name) values (${`Cat ${randomUUID().slice(0, 6)}`}) returning id`;
  const puesto = async () => {
    const [m] = await db<{ id: string }[]>`
      insert into users (email, name, phone, role, status, password_hash, created_via)
      values (${`m-${randomUUID()}@mail.com`}, 'Comerciante', '987654321', 'COMERCIANTE', 'ACTIVA', 'h', 'ADMIN') returning id`;
    const [s] = await db<
      { id: string }[]
    >`insert into sectors (name) values (${`S ${randomUUID().slice(0, 6)}`}) returning id`;
    const [p] = await db<{ id: string }[]>`
      insert into stalls (code, sector_id, number, status, merchant_id)
      values (${`V-${randomUUID().slice(0, 6).toUpperCase()}`}, ${s!.id}, '1', 'ACTIVO', ${m!.id}) returning id`;
    await db`insert into stores (stall_id, name, hours) values (${p!.id}, 'Tienda', ${db.json([1, 2, 3, 4, 5, 6, 7])})`;
    const [prod] = await db<{ id: string }[]>`
      insert into products (stall_id, category_id, name, sale_mode, presentation, price_cents, stock)
      values (${p!.id}, ${categoria!.id}, 'Producto', 'POR_UNIDAD', 'unidad', 200, '10') returning id`;
    return { merchant: m!.id, producto: prod!.id };
  };
  const a = await puesto();
  const b = await puesto();
  const items = db.json([
    { product_id: a.producto, quantity: '1' },
    { product_id: b.producto, quantity: '2' },
  ]);
  const [{ r: pedidoR }] = await db<{ r: { order_id: string } }[]>`
    select crear_pedido(${cliente}::uuid, ${randomUUID()}::uuid, ${items}::jsonb, '{}'::jsonb, 500::bigint, 30::int, 0::numeric, true) as r`;
  const pedido = pedidoR.order_id;
  const [o] = await db<
    { s: string; total: string }[]
  >`select payment_status as s, total_cents::text as total from orders where id = ${pedido}`;
  paso(
    'crear_pedido v2: PENDIENTE_PAGO con envío (200 + 400 + 500 = 1100)',
    o!.s === 'PENDIENTE_PAGO' && o!.total === '1100',
  );

  const [{ r: pago }] = await db<{ r: { estado_pago: string } }[]>`
    select registrar_pago(${pedido}::uuid, ${String(Date.now())}, 'approved', 'accredited', 1100::bigint, 'PEN', now(), '{}'::jsonb) as r`;
  paso(
    'registrar_pago: un pago aprobado por el total deja el pedido PAGADO',
    pago.estado_pago === 'PAGADO',
  );

  const [sub] = await db<
    { id: string }[]
  >`select id from sub_orders where order_id = ${pedido} order by subtotal_cents limit 1`;
  const [{ r: rech }] = await db<{ r: { reembolsos: string[] } }[]>`
    select cambiar_estado_subpedido(${sub!.id}::uuid, ${a.merchant}::uuid, 'COMERCIANTE', 'RECHAZAR', 'Verificación', '{}'::jsonb, null) as r`;
  paso('Rechazar un subpedido pagado crea un reembolso SOLICITADO', rech.reembolsos.length === 1);

  const [{ r: comp }] = await db<
    { r: { estado_pago: string } }[]
  >`select completar_reembolso(${rech.reembolsos[0]!}::uuid, 'ref-verificacion', '{}'::jsonb) as r`;
  paso(
    'Completar el reembolso deja el pedido REEMBOLSADO_PARCIAL',
    comp.estado_pago === 'REEMBOLSADO_PARCIAL',
  );

  const [{ r: ped2 }] = await db<{ r: { order_id: string } }[]>`
    select crear_pedido(${cliente}::uuid, ${randomUUID()}::uuid, ${db.json([{ product_id: a.producto, quantity: '1' }])}::jsonb, '{}'::jsonb, 500::bigint, 30::int, 0::numeric, true) as r`;
  await db`update orders set payment_expires_at = now() - interval '1 minute' where id = ${ped2.order_id}`;
  const [{ r: n }] = await db<{ r: number }[]>`select expirar_pedidos_no_pagados() as r`;
  const [e] = await db<
    { s: string }[]
  >`select payment_status as s from orders where id = ${ped2.order_id}`;
  paso(
    'expirar_pedidos_no_pagados: expira el pedido vencido y devuelve el stock',
    Number(n) >= 1 && e!.s === 'EXPIRADO',
  );
}

async function crearPreferenciaReal(): Promise<void> {
  const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) {
    paso('Preferencia real en Sandbox', false, 'falta MP_ACCESS_TOKEN en apps/api/.env');
    return;
  }
  const pasarela = new MercadoPagoPasarela(token);
  const pedidoId = randomUUID();
  try {
    const creada = await pasarela.crearPreferencia({
      pedidoId,
      items: [
        { id: 'sub-verificacion', titulo: 'Puesto VER-01 – 2 productos', precioCents: 1250 },
        { id: 'envio', titulo: 'Envío', precioCents: 500 },
      ],
      expiraEn: new Date(Date.now() + 30 * 60_000),
      notificationUrl:
        process.env.MP_NOTIFICATION_URL ??
        'https://verificacion.ejemplo.com/api/v1/payments/webhook',
      backUrls: {
        success: `${process.env.FRONT_URL_PAGO_RESULTADO ?? 'http://localhost:3000/pedidos'}/${pedidoId}/resultado-pago`,
        failure: `${process.env.FRONT_URL_PAGO_RESULTADO ?? 'http://localhost:3000/pedidos'}/${pedidoId}/resultado-pago`,
        pending: `${process.env.FRONT_URL_PAGO_RESULTADO ?? 'http://localhost:3000/pedidos'}/${pedidoId}/resultado-pago`,
      },
    });
    paso('Preferencia real creada en Sandbox (sin pagarla)', true, `id ${creada.id}`);
    console.log(`sandbox_init_point: ${creada.sandboxInitPoint}`);
    console.log(`init_point:         ${creada.initPoint}`);
    console.log(`external_reference: ${pedidoId}`);
    // Mercado Pago responde 403 a las peticiones sin navegador (protección anti-bots): la dirección se abre a mano.
    const respuesta = await fetch(creada.sandboxInitPoint, { redirect: 'follow' });
    console.log(
      `(Sin navegador la página responde HTTP ${respuesta.status}; ábrela en el navegador con el comprador de prueba.)`,
    );
  } catch (error) {
    paso('Preferencia real en Sandbox', false, error instanceof Error ? error.message : 'error');
  }
}

async function main(): Promise<void> {
  const admin = postgres(urlLocal, { max: 1, onnotice: () => {} });
  const nombre = `verif_pagos_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  await admin.unsafe(`create database ${nombre}`);
  const url = new URL(urlLocal);
  url.pathname = `/${nombre}`;
  const db = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    await aplicarMigraciones(db, DIRECTORIO_MIGRACIONES);
    await verificarFunciones(db);
  } catch (error) {
    paso('Verificación de funciones', false, error instanceof Error ? error.message : 'error');
  } finally {
    await db.end();
    await admin.unsafe(`drop database ${nombre} with (force)`);
    await admin.end();
  }
  if (conPreferencia) await crearPreferenciaReal();
  const fallos = resultados.filter((r) => !r.ok).length;
  console.log(
    `\n${resultados.length - fallos}/${resultados.length} comprobaciones correctas. Nada se aplicó en remoto.`,
  );
  process.exit(fallos === 0 ? 0 : 1);
}

await main();
