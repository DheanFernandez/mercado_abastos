import { Module } from '@nestjs/common';
import { StorageModule } from '../../common/storage/storage.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { MarketModule } from '../market/market.module.js';
import { AuditoriaCatalogo } from './application/auditar.js';

/**
 * Categorías, productos, imágenes y stock del producto (spec 003). Depende de market (solo
 * `AccesoPuestos`, RB-01), de auth (guards de rol) y de audit; ninguno de ellos depende de catalog.
 */
@Module({
  imports: [AuthModule, AuditModule, MarketModule, StorageModule],
  providers: [AuditoriaCatalogo],
})
export class CatalogModule {}
