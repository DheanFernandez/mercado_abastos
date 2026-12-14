import { Global, Module } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.schema.js';
import { REDIS_ACELERACION } from '../../redis/redis.module.js';
import { CatalogoCache } from './catalogo-cache.js';

/** Caché del catálogo público (Redis, cache-aside). Global: la usan los controladores de catalog y market. */
@Global()
@Module({
  providers: [
    {
      provide: CatalogoCache,
      useFactory: (redis: Redis, config: AppConfig) =>
        new CatalogoCache(
          redis,
          config.CATALOGO_CACHE,
          config.LOG_REQUESTS,
          config.CATALOGO_HIT_CRUDO,
        ),
      inject: [REDIS_ACELERACION, APP_CONFIG],
    },
  ],
  exports: [CatalogoCache],
})
export class CatalogoCacheModule {}
