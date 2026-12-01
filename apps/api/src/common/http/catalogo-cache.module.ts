import { Global, Module } from '@nestjs/common';
import { CatalogoCache } from './catalogo-cache.js';

/** Caché del catálogo público (Redis, cache-aside). Global: la usan los controladores de catalog y market. */
@Global()
@Module({ providers: [CatalogoCache], exports: [CatalogoCache] })
export class CatalogoCacheModule {}
