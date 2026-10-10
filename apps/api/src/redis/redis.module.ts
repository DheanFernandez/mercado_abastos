import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { redactSecrets } from '../common/redact.js';

/**
 * Cliente ioredis compartido (caché, rate limiting, reservas con TTL).
 * BullMQ creará sus propias conexiones con `redis.duplicate({ maxRetriesPerRequest: null })`.
 */
export const REDIS = Symbol('REDIS');

const logger = new Logger('Redis');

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
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly client: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.client.status === 'wait' || this.client.status === 'end') {
      this.client.disconnect();
      return;
    }
    await this.client.quit().catch(() => this.client.disconnect());
    logger.log('Conexión a Redis cerrada');
  }
}
