import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis, type RedisOptions } from 'ioredis';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { redactSecrets } from '../common/redact.js';

/**
 * Cliente ioredis compartido (caché, rate limiting, reservas con TTL).
 * BullMQ creará sus propias conexiones con `redis.duplicate({ maxRetriesPerRequest: null })`.
 */
export const REDIS = Symbol('REDIS');

/**
 * Cliente de aceleración (research R5, principio V): marca de sesión, contadores de bloqueo y
 * límites por IP. Falla rápido en vez de esperar: sin cola offline (con Redis desconectado el
 * comando se rechaza al instante), un solo reintento y 500 ms como máximo por comando. Así, con
 * Redis caído o colgado, cada uso falla en menos de 1 s y se aplica el respaldo en PostgreSQL.
 */
export const REDIS_ACELERACION = Symbol('REDIS_ACELERACION');

export const OPCIONES_ACELERACION = {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  commandTimeout: 500,
  connectTimeout: 1000,
} satisfies RedisOptions;

const logger = new Logger('Redis');

/** Registra los errores de conexión sin repetir el mismo mensaje más de una vez por minuto. */
function registrarErrores(cliente: Redis, nombre: string): void {
  let ultimo = '';
  let ultimoEn = 0;
  cliente.on('error', (error: Error) => {
    const mensaje = redactSecrets(error.message || error.name);
    const ahora = Date.now();
    if (mensaje === ultimo && ahora - ultimoEn < 60_000) return;
    ultimo = mensaje;
    ultimoEn = ahora;
    logger.warn(`${nombre}: ${mensaje}`);
  });
}

/**
 * Conecta en cuanto se crea: sin cola offline, un cliente sin conectar rechazaría todo.
 * `autoPipelining` (REDIS_AUTO_PIPELINING, solo pruebas de carga locales) agrupa en una sola escritura al
 * socket los comandos emitidos en el mismo ciclo del event loop; no cambia los timeouts ni el respaldo.
 */
export function crearClienteAceleracion(url: string, autoPipelining = false): Redis {
  const cliente = new Redis(url, {
    ...OPCIONES_ACELERACION,
    ...(autoPipelining && { enableAutoPipelining: true }),
  });
  registrarErrores(cliente, 'aceleración');
  return cliente;
}

async function cerrar(cliente: Redis): Promise<void> {
  if (cliente.status !== 'ready') {
    cliente.disconnect();
    return;
  }
  await cliente.quit().catch(() => cliente.disconnect());
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Redis => {
        // Con rediss:// ioredis activa TLS automáticamente (Upstash lo exige).
        const client = new Redis(config.REDIS_URL, {
          lazyConnect: true,
          connectTimeout: 3000,
          maxRetriesPerRequest: 1,
        });
        client.on('error', (error: Error) => logger.warn(redactSecrets(error.message)));
        return client;
      },
    },
    {
      provide: REDIS_ACELERACION,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Redis =>
        crearClienteAceleracion(config.REDIS_URL, config.REDIS_AUTO_PIPELINING),
    },
  ],
  exports: [REDIS, REDIS_ACELERACION],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(
    @Inject(REDIS) private readonly client: Redis,
    @Inject(REDIS_ACELERACION) private readonly aceleracion: Redis,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([cerrar(this.client), cerrar(this.aceleracion)]);
    logger.log('Conexiones a Redis cerradas');
  }
}
