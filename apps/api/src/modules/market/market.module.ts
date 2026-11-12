import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';

/**
 * Mercado, puestos, comerciantes y tiendas virtuales (spec 002). Depende de auth (directorio de
 * usuarios y restricciones de rol, research R2) y de audit; ninguno de los dos depende de market.
 */
@Module({
  imports: [AuthModule, AuditModule],
  controllers: [],
  providers: [],
})
export class MarketModule {}
