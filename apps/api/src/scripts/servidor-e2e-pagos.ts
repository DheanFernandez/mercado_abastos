import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import postgres, { type Sql } from 'postgres';
import { AppModule } from '../app.module.js';
import { configurarApp } from '../app.setup.js';
import { LoggerSeguro } from '../common/logging/logger-seguro.js';
import { APP_CONFIG } from '../config/config.module.js';
import { parseEnv } from '../config/env.schema.js';
import { PG_CLIENT } from '../database/database.module.js';
import { aplicarMigraciones } from '../database/migraciones.js';
import { PASARELA_PAGOS } from '../modules/payments/application/ports/pasarela-pagos.js';
import { PasarelaMemoria } from '../modules/payments/infrastructure/pasarela-memoria.js';
import { DIRECTORIO_MIGRACIONES } from './entorno-local.js';
import { sembrarAdmin } from './sembrar-admin.js';

/**
 * SERVIDOR SOLO PARA PRUEBAS DE NAVEGADOR (spec 008, Bloque C). Arranca la API completa con el pago habilitado
 * (`MP_MODO=sandbox`) pero con Mercado Pago SIMULADO en memoria, sobre una base de datos propia y desechable del
 * PostgreSQL de pruebas (`pnpm test:infra:up`), y expone un panel de control (`/__sim/*`) para que la prueba haga
 * de "Mercado Pago": aprobar o rechazar un pago, hacer fallar un reembolso o vencer un pedido sin esperar 30 min.
 * Nunca se usa en producción ni en desarrollo normal: está fuera de `src/main.ts` y exige un PostgreSQL local.
 *
 *   pnpm --filter web test:web:e2e:pagos      (lo arranca Playwright en el puerto 4100)
 */

const PUERTO = Number(process.env.E2E_API_PORT ?? 4100);
const WEB = process.env.E2E_WEB_URL ?? 'http://localhost:3100';
const PG_SERVIDOR = process.env.E2E_PG_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54329';
const REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://127.0.0.1:63799/3';
const NOMBRE_BD = 'mercado_e2e_pagos';
export const ADMIN_E2E = { email: 'admin@mercado.local', password: 'admin-local-123' };

if (!/(127\.0\.0\.1|localhost)/.test(PG_SERVIDOR)) {
  console.error('servidor-e2e-pagos: solo se ejecuta contra un PostgreSQL local.');
  process.exit(1);
}

async function prepararBd(): Promise<string> {
  const admin = postgres(`${PG_SERVIDOR}/postgres`, {
    max: 1,
    connect_timeout: 5,
    onnotice: () => {},
  });
  try {
    await admin.unsafe(`drop database if exists ${NOMBRE_BD} with (force)`);
    await admin.unsafe(`create database ${NOMBRE_BD}`);
  } finally {
    await admin.end();
  }
  const url = `${PG_SERVIDOR}/${NOMBRE_BD}`;
  const db = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await aplicarMigraciones(db, DIRECTORIO_MIGRACIONES);
  } finally {
    await db.end();
  }
  await sembrarAdmin({
    env: {
      DATABASE_URL: url,
      SEED_ADMIN_EMAIL: ADMIN_E2E.email,
      SEED_ADMIN_NAME: 'Admin e2e',
      SEED_ADMIN_PHONE: '987654321',
      SEED_ADMIN_PASSWORD: ADMIN_E2E.password,
    },
    salida: () => {},
  });
  return url;
}

function leerJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolver, rechazar) => {
    let texto = '';
    req.on('data', (trozo: Buffer) => (texto += trozo.toString('utf8')));
    req.on('end', () => {
      try {
        resolver(texto ? (JSON.parse(texto) as Record<string, unknown>) : {});
      } catch (error) {
        rechazar(error);
      }
    });
    req.on('error', rechazar);
  });
}

function responder(res: ServerResponse, estado: number, cuerpo: unknown): void {
  res.statusCode = estado;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(cuerpo));
}

async function main(): Promise<void> {
  const databaseUrl = await prepararBd();
  Object.assign(process.env, {
    // `development`: solo así el buzón local (apps/api/.correos) guarda los enlaces de activación que leen las ayudas.
    NODE_ENV: 'development',
    PORT: String(PUERTO),
    DATABASE_URL: databaseUrl,
    REDIS_URL,
    JWT_SECRET: 'secreto-e2e-pagos-0123456789-abcdefghij',
    SUPABASE_URL: 'http://localhost:54321',
    SUPABASE_ANON_KEY: 'anon-e2e',
    SUPABASE_SERVICE_ROLE_KEY: 'service-e2e',
    APP_WEB_URL: WEB,
    CORS_ORIGINS: WEB,
    COOKIE_SECURE: 'false',
    EMAIL_PROVIDER: 'console',
    // Cada escenario crea comerciantes y clientes nuevos: los límites por IP no deben estorbar.
    AUTH_RL_REGISTRO: '1000/3600',
    AUTH_RL_LOGIN: '1000/900',
    AUTH_RL_REFRESH: '1000/900',
    AUTH_RL_TOKEN: '1000/3600',
    ORDERS_RL_CREAR: '1000/900',
    ORDERS_RL_CREAR_IP: '1000/900',
    ORDERS_RL_COTIZAR: '10000/60',
    PAGOS_RL_USUARIO: '1000/900',
    PAGOS_RL_WEBHOOK: '1000/60',
    MP_MODO: 'sandbox',
    MP_ACCESS_TOKEN: 'TEST-0000000000000000-e2e-simulado',
    MP_WEBHOOK_SECRET: 'whsec-e2e-simulado-0123456789',
    MP_NOTIFICATION_URL: `http://127.0.0.1:${PUERTO}/api/v1/payments/webhook`,
    FRONT_URL_PAGO_RESULTADO: `${WEB}/pedidos`,
    PAGO_EXPIRACION_MIN: '30',
    ENVIO_TARIFA_FIJA: '5.00',
  });
  const config = parseEnv(process.env);
  const pasarela = new PasarelaMemoria();

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(PASARELA_PAGOS)
    .useValue(pasarela)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: new LoggerSeguro(),
  });
  await configurarApp(app, config);
  const sql = app.get<Sql>(PG_CLIENT);

  // Panel de control de la prueba: hace de "Mercado Pago" (solo en este servidor).
  const express = app.getHttpAdapter().getInstance() as {
    post: (ruta: string, manejador: (req: IncomingMessage, res: ServerResponse) => void) => void;
    get: (ruta: string, manejador: (req: IncomingMessage, res: ServerResponse) => void) => void;
  };
  const ruta = (
    metodo: 'post' | 'get',
    camino: string,
    trabajo: (cuerpo: Record<string, unknown>) => Promise<unknown>,
  ) =>
    express[metodo](camino, (req, res) => {
      leerJson(req)
        .then(trabajo)
        .then((r) => responder(res, 200, r))
        .catch((e: unknown) =>
          responder(res, 500, { error: e instanceof Error ? e.message : 'error' }),
        );
    });

  // Programa un pago del pedido en el "proveedor": aprobado por el total exacto, salvo que se indique otra cosa.
  ruta('post', '/__sim/pago', async (c) => {
    const pedidoId = String(c.pedidoId);
    const [o] = await sql<
      { total: string }[]
    >`select total_cents::text as total from orders where id = ${pedidoId}`;
    if (!o) throw new Error('pedido inexistente');
    const id = String(Date.now()) + String(Math.floor(Math.random() * 1000));
    pasarela.registrarPago({
      id,
      referenciaExterna: pedidoId,
      status: (c.status as 'approved') ?? 'approved',
      montoCents: Number(c.montoCents ?? o.total),
      aprobadoEn: new Date(),
    });
    return { id };
  });
  ruta('post', '/__sim/fallar', async (c) => {
    pasarela.fallar(c.operacion as 'reembolsar', Number(c.veces ?? 1));
    return { ok: true };
  });
  ruta('post', '/__sim/vencer', async (c) => {
    await sql`update orders set payment_expires_at = now() - interval '1 minute' where id = ${String(c.pedidoId)}`;
    return { ok: true };
  });
  ruta('post', '/__sim/barrer', async () => ({
    expirados: (await sql<{ n: string }[]>`select expirar_pedidos_no_pagados()::text as n`)[0]!.n,
  }));
  ruta('post', '/__sim/reiniciar', async () => {
    pasarela.reiniciar();
    return { ok: true };
  });
  ruta('get', '/__sim/estado', async () => ({
    preferencias: pasarela.preferencias.map((p) => ({
      id: p.id,
      pedidoId: p.datos.pedidoId,
      items: p.datos.items,
    })),
    reembolsos: [...pasarela.reembolsos.values()],
    llamadasReembolso: pasarela.llamadasReembolso.length,
    // Un identificador al azar permite reconocer una instancia nueva del servidor.
    instancia: randomUUID(),
  }));

  await app.listen(PUERTO, '127.0.0.1');
  console.log(
    `API e2e de pagos lista en http://127.0.0.1:${PUERTO} (Mercado Pago simulado, base ${NOMBRE_BD})`,
  );
}

await main();
