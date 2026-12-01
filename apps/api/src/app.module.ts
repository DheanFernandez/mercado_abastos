import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { MarketModule } from './modules/market/market.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { CatalogoCacheModule } from './common/http/catalogo-cache.module.js';
import { RedisModule } from './redis/redis.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    RedisModule,
    CatalogoCacheModule,
    HealthModule,
    AuditModule,
    NotificationsModule,
    AuthModule,
    MarketModule,
    CatalogModule,
    InventoryModule,
    OrdersModule,
    PaymentsModule,
    DashboardModule,
    AiModule,
  ],
})
export class AppModule {}
