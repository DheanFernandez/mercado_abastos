import { ALMACEN_IMAGENES } from '../../src/common/storage/almacen-imagenes.port.js';
import { AlmacenImagenesMemoria } from '../../src/common/storage/almacen-memoria.js';
import type { Server } from 'node:http';
import type { LogLevel, Type } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Redis } from 'ioredis';
import type { Sql } from 'postgres';
import { AppModule } from '../../src/app.module.js';
import { configurarApp, crearAdaptadorHttp } from '../../src/app.setup.js';
import { LoggerSeguro } from '../../src/common/logging/logger-seguro.js';
import { APP_CONFIG } from '../../src/config/config.module.js';
import { parseEnv, type AppConfig } from '../../src/config/env.schema.js';
import { DATABASE, PG_CLIENT, type Database } from '../../src/database/database.module.js';
import { COLA_RECUPERACION } from '../../src/modules/auth/application/ports/cola-recuperacion.js';
import { RELOJ, type Reloj } from '../../src/modules/auth/application/ports/reloj.js';
import type { BullmqColaRecuperacion } from '../../src/modules/auth/infrastructure/bullmq-recuperacion.queue.js';
import {
  EMAIL_SENDER,
  type Correo,
  type EmailSender,
} from '../../src/modules/notifications/application/email-sender.port.js';
import { ConsoleEmailSender } from '../../src/modules/notifications/infrastructure/console-email-sender.js';

/** Redis "caído": un puerto donde nadie escucha, para probar los respaldos sin parar el contenedor. */
export const REDIS_CAIDO_URL = 'redis://127.0.0.1:1';

/** Reloj controlable desde las pruebas. Empieza en la hora real. */
export class RelojPrueba implements Reloj {
  private desfaseMs = 0;

  ahora(): Date {
    return new Date(Date.now() + this.desfaseMs);
  }

  avanzar(ms: number): void {
    this.desfaseMs += ms;
  }
}

/** Logger que guarda cada mensaje (con sus parámetros) en memoria en vez de escribirlo. */
/**
 * LoggerSeguro que guarda en memoria lo que escribiría, ya redactado: las pruebas de SC-008
 * comprueban exactamente la misma redacción que se usa en producción.
 */
class LoggerCaptura extends LoggerSeguro {
  constructor(private readonly destino: string[]) {
    super({ logLevels: ['log', 'error', 'warn', 'debug', 'verbose', 'fatal'] });
  }

  protected override escribir(
    messages: unknown[],
    context?: string,
    logLevel?: LogLevel,
    _stream?: 'stdout' | 'stderr',
    errorStack?: unknown,
  ): void {
    const pila = errorStack === undefined ? [] : [errorStack];
    this.destino.push(
      `${(logLevel ?? 'log').toUpperCase()} [${context ?? ''}] ${[...messages, ...pila].map(texto).join(' ')}`,
    );
  }

  protected override escribirPila(stack: string): void {
    if (stack) this.destino.push(`STACK ${stack}`);
  }
}

function texto(valor: unknown): string {
  if (typeof valor === 'string') return valor;
  try {
    return JSON.stringify(valor);
  } catch {
    return String(valor);
  }
}

export interface OpcionesAppPrueba {
  reloj?: Reloj;
  /** Todas las conexiones Redis de la app apuntan a un puerto cerrado. */
  redisCaido?: boolean;
  /** Variables de entorno adicionales o que sustituyen a las de `testEnv` (p. ej. el pago, spec 008). */
  env?: Record<string, string>;
  /** Guarda en `logs` todo lo que la app escribe con el Logger de NestJS (SC-008). */
  capturarLogs?: boolean;
  /** Controladores solo de prueba (p. ej. una ruta sin decoradores para probar los guards). */
  controladores?: Type[];
  /** Sobrescrituras adicionales del módulo (p. ej. un AuditRecorder que falla). */
  ajustar?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
}

export interface AppPrueba {
  app: NestExpressApplication;
  http: Server;
  config: AppConfig;
  db: Database;
  sql: Sql;
  /** Mensajes de log capturados (solo con `capturarLogs`). */
  logs: string[];
  /** Vacía las tablas (salvo audit_log, que es de solo inserción) y el Redis de pruebas. */
  limpiar(): Promise<void>;
  /** Espera (hasta 10 s) el último correo enviado a `para` por el adaptador de consola. */
  esperarCorreo(para: string): Promise<Correo>;
  /** Espera (hasta 10 s) a que el worker termine todos los trabajos de recuperación encolados. */
  esperarRecuperaciones(): Promise<void>;
  cerrar(): Promise<void>;
}

const TABLAS = [
  'users',
  'auth_sessions',
  'auth_refresh_tokens',
  'auth_one_time_tokens',
  'account_status_log',
  // Spec 002 (market)
  'sectors',
  'stalls',
  'stall_status_log',
  'stall_assignments',
  'stores',
  // Spec 003 (catalog)
  'categories',
  'products',
  'product_images',
  // Specs 005+006 (orders, inventory)
  'orders',
  'sub_orders',
  'order_items',
  'stock_movements',
  // Spec 008 (payments)
  'payments',
  'refunds',
  'webhook_events',
];

/** Arranca la API completa con `configurarApp`, contra el PostgreSQL y el Redis de Docker. */
export async function crearAppPrueba(opciones: OpcionesAppPrueba = {}): Promise<AppPrueba> {
  const config = parseEnv({
    ...process.env,
    ...opciones.env,
    ...(opciones.redisCaido ? { REDIS_URL: REDIS_CAIDO_URL } : {}),
  });
  let builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: opciones.controladores ?? [],
  })
    .overrideProvider(APP_CONFIG)
    .useValue(config);
  // Spec 003: el almacén de imágenes es siempre el doble en memoria SIN autoSubida; cada prueba
  // simula la subida del navegador con `almacenDe(t).simularSubida(...)`.
  builder = builder.overrideProvider(ALMACEN_IMAGENES).useValue(new AlmacenImagenesMemoria());
  if (opciones.reloj) builder = builder.overrideProvider(RELOJ).useValue(opciones.reloj);
  if (opciones.ajustar) builder = opciones.ajustar(builder);

  const moduleRef = await builder.compile();
  const logs: string[] = [];
  const logger = opciones.capturarLogs ? new LoggerCaptura(logs) : (['error'] as LogLevel[]);
  // HTTP_ADAPTER=fastify ENTORNO_CARGA=true corre la misma batería contra el adaptador de las pruebas de carga
  // (spec 013; sin la marca, parseEnv rechaza fastify: FR-001).
  const adaptador = crearAdaptadorHttp(config);
  const app = (
    adaptador
      ? moduleRef.createNestApplication<NestFastifyApplication>(adaptador, {
          logger,
          bodyParser: false,
        })
      : moduleRef.createNestApplication<NestExpressApplication>({ logger })
  ) as NestExpressApplication;
  await configurarApp(app, config);
  await app.init();
  if (adaptador)
    await (app as unknown as NestFastifyApplication).getHttpAdapter().getInstance().ready();

  const sql = app.get<Sql>(PG_CLIENT);
  return {
    app,
    http: app.getHttpServer() as Server,
    config,
    db: app.get<Database>(DATABASE),
    sql,
    logs,
    async limpiar() {
      await sql.unsafe(`truncate ${TABLAS.join(', ')} cascade`);
      const redis = new Redis(process.env.REDIS_URL!, { lazyConnect: true });
      try {
        await redis.connect();
        await redis.flushdb();
      } finally {
        redis.disconnect();
      }
    },
    async esperarCorreo(para: string) {
      const sender = app.get<EmailSender>(EMAIL_SENDER);
      if (!(sender instanceof ConsoleEmailSender)) {
        throw new Error('esperarCorreo requiere EMAIL_PROVIDER=console');
      }
      // El correo pasa por la cola de recuperación y luego por la de correo: dos saltos de worker.
      const limite = Date.now() + 10_000;
      while (Date.now() < limite) {
        const correo = sender.ultimoPara(para);
        if (correo) return correo;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`No llegó ningún correo para ${para} en 10 s`);
    },
    async esperarRecuperaciones() {
      const cola = app.get<BullmqColaRecuperacion>(COLA_RECUPERACION);
      const limite = Date.now() + 10_000;
      while ((await cola.trabajosPendientes()) > 0) {
        if (Date.now() > limite) throw new Error('El worker de recuperación no terminó en 10 s');
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    },
    async cerrar() {
      await app.close();
    },
  };
}
