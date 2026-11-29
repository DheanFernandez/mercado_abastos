import { Module } from '@nestjs/common';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.schema.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AplicarPago } from './application/aplicar-pago.js';
import { EjecutarReembolsosUseCase } from './application/ejecutar-reembolsos.use-case.js';
import {
  CancelarPedidoNoPagadoUseCase,
  VerificarPagoUseCase,
  VerPagoPedidoUseCase,
} from './application/pagos-cliente.use-cases.js';
import { PAGOS_REPOSITORY } from './application/ports/pagos.repository.js';
import { PASARELA_PAGOS, type PasarelaPagos } from './application/ports/pasarela-pagos.js';
import { TotalesPagosUseCase } from './application/totales-pagos.use-case.js';
import { PrepararPagoUseCase } from './application/preparar-pago.use-case.js';
import { ProcesarWebhookUseCase } from './application/procesar-webhook.use-case.js';
import {
  ListarReembolsosAdminUseCase,
  ReintentarReembolsoUseCase,
} from './application/reembolsos-admin.use-cases.js';
import { DrizzlePagosRepository } from './infrastructure/drizzle-pagos.repository.js';
import { MercadoPagoPasarela } from './infrastructure/mercadopago-pasarela.js';
import { PasarelaDeshabilitada } from './infrastructure/pasarela-deshabilitada.js';
import { AdminRefundsController } from './presentation/admin-refunds.controller.js';
import { OrderPaymentsController } from './presentation/order-payments.controller.js';
import { PaymentsWebhookController } from './presentation/payments-webhook.controller.js';

/**
 * Pago único del pedido con Mercado Pago Checkout Pro (spec 008, ADR-009). La pasarela es un puerto
 * (`PASARELA_PAGOS`): el SDK solo vive en `infrastructure/`; con `MP_MODO=deshabilitado` no hay cobro. Las
 * transiciones de pago, la expiración y los reembolsos son funciones SQL (research R3). `orders` usa
 * `EjecutarReembolsosUseCase` (único export) tras rechazar o cancelar un subpedido pagado.
 */
@Module({
  imports: [AuthModule, AuditModule],
  controllers: [OrderPaymentsController, PaymentsWebhookController, AdminRefundsController],
  providers: [
    { provide: PAGOS_REPOSITORY, useClass: DrizzlePagosRepository },
    {
      provide: PASARELA_PAGOS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): PasarelaPagos =>
        config.MP_MODO === 'sandbox' && config.MP_ACCESS_TOKEN
          ? new MercadoPagoPasarela(config.MP_ACCESS_TOKEN)
          : new PasarelaDeshabilitada(),
    },
    PrepararPagoUseCase,
    VerPagoPedidoUseCase,
    CancelarPedidoNoPagadoUseCase,
    VerificarPagoUseCase,
    ProcesarWebhookUseCase,
    AplicarPago,
    EjecutarReembolsosUseCase,
    ListarReembolsosAdminUseCase,
    ReintentarReembolsoUseCase,
    TotalesPagosUseCase,
  ],
  exports: [EjecutarReembolsosUseCase, TotalesPagosUseCase],
})
export class PaymentsModule {}
