import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MarketModule } from '../market/market.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import {
  BandejaComercianteUseCase,
  CambiarEstadoComercianteUseCase,
  CancelarSubpedidoUseCase,
  CotizarPedidoUseCase,
  CrearPedidoUseCase,
  ListarMisPedidosUseCase,
  ListarPedidosAdminUseCase,
  VerMiPedidoUseCase,
  VerSubpedidoComercianteUseCase,
} from './application/pedidos/pedidos.use-cases.js';
import {
  DesbloquearEntregaUseCase,
  EntregarPedidoUseCase,
  LiberarPedidoUseCase,
  ListarDisponiblesUseCase,
  ListarMisEntregasUseCase,
  RecogerSubpedidoUseCase,
  ResumenAdminUseCase,
  TomarPedidoUseCase,
  VerEntregaUseCase,
} from './application/entregas/entregas.use-cases.js';
import { ENTREGAS_REPOSITORY } from './application/ports/entregas.repository.js';
import { PEDIDOS_REPOSITORY } from './application/ports/pedidos.repository.js';
import { DrizzleEntregasRepository } from './infrastructure/drizzle-entregas.repository.js';
import { DrizzlePedidosRepository } from './infrastructure/drizzle-pedidos.repository.js';
import { AdminDeliveryController } from './presentation/admin-delivery.controller.js';
import { MeDeliveriesController } from './presentation/me-deliveries.controller.js';
import { MeOrdersController } from './presentation/me-orders.controller.js';
import { MeSubOrdersController } from './presentation/me-sub-orders.controller.js';
import { OrdersController } from './presentation/orders.controller.js';

/**
 * Pedidos y subpedidos (specs 005+006) y entregas con repartidor (spec 009). Depende de auth (guards de rol y límite por IP) y de market
 * (solo `AccesoPuestos`, para los puestos del comerciante). Las escrituras son las funciones SQL
 * `crear_pedido` y `cambiar_estado_subpedido`, que también auditan y mueven el stock.
 */
@Module({
  imports: [AuthModule, MarketModule, PaymentsModule],
  controllers: [
    OrdersController,
    MeOrdersController,
    MeSubOrdersController,
    MeDeliveriesController,
    AdminDeliveryController,
  ],
  providers: [
    { provide: PEDIDOS_REPOSITORY, useClass: DrizzlePedidosRepository },
    { provide: ENTREGAS_REPOSITORY, useClass: DrizzleEntregasRepository },
    CrearPedidoUseCase,
    CotizarPedidoUseCase,
    ListarMisPedidosUseCase,
    VerMiPedidoUseCase,
    CancelarSubpedidoUseCase,
    BandejaComercianteUseCase,
    VerSubpedidoComercianteUseCase,
    CambiarEstadoComercianteUseCase,
    ListarPedidosAdminUseCase,
    ListarDisponiblesUseCase,
    TomarPedidoUseCase,
    ListarMisEntregasUseCase,
    VerEntregaUseCase,
    RecogerSubpedidoUseCase,
    EntregarPedidoUseCase,
    ResumenAdminUseCase,
    LiberarPedidoUseCase,
    DesbloquearEntregaUseCase,
  ],
})
export class OrdersModule {}
