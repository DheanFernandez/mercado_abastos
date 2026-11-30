import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DASHBOARD_REPOSITORY } from './application/dashboard.js';
import { ConsultarDashboardUseCase } from './application/consultar-dashboard.use-case.js';
import { DrizzleDashboardRepository } from './infrastructure/drizzle-dashboard.repository.js';
import { AdminDashboardController } from './presentation/admin-dashboard.controller.js';

/** Tablero del admin (GET /admin/dashboard): solo lectura, sin tablas ni migraciones propias. */
@Module({
  imports: [AuthModule],
  controllers: [AdminDashboardController],
  providers: [
    { provide: DASHBOARD_REPOSITORY, useClass: DrizzleDashboardRepository },
    ConsultarDashboardUseCase,
  ],
})
export class DashboardModule {}
