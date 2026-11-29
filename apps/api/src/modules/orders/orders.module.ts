import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MarketModule } from '../market/market.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import {
  BandejaComercianteUseCase,
  CambiarEstadoComercianteUseCase,
  CancelarSubpedidoUseCase,
  CrearPedidoUseCase,
  ListarMisPedidosUseCase,
  ListarPedidosAdminUseCase,
  VerMiPedidoUseCase,
  VerSubpedidoComercianteUseCase,
} from './application/pedidos/pedidos.use-cases.js';
import { PEDIDOS_REPOSITORY } from './application/ports/pedidos.repository.js';
import { DrizzlePedidosRepository } from './infrastructure/drizzle-pedidos.repository.js';
import { MeOrdersController } from './presentation/me-orders.controller.js';
import { MeSubOrdersController } from './presentation/me-sub-orders.controller.js';
import { OrdersController } from './presentation/orders.controller.js';

/**
 * Pedidos y subpedidos (specs 005+006). Depende de auth (guards de rol y límite por IP) y de market
 * (solo `AccesoPuestos`, para los puestos del comerciante). Las escrituras son las funciones SQL
 * `crear_pedido` y `cambiar_estado_subpedido`, que también auditan y mueven el stock.
 */
@Module({
  imports: [AuthModule, MarketModule, PaymentsModule],
  controllers: [OrdersController, MeOrdersController, MeSubOrdersController],
  providers: [
    { provide: PEDIDOS_REPOSITORY, useClass: DrizzlePedidosRepository },
    CrearPedidoUseCase,
    ListarMisPedidosUseCase,
    VerMiPedidoUseCase,
    CancelarSubpedidoUseCase,
    BandejaComercianteUseCase,
    VerSubpedidoComercianteUseCase,
    CambiarEstadoComercianteUseCase,
    ListarPedidosAdminUseCase,
  ],
})
export class OrdersModule {}
