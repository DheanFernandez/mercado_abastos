import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { paginaSchema, type PaginaInput, type PaginaPedidos, type Pedido } from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
import {
  CancelarSubpedidoUseCase,
  ListarMisPedidosUseCase,
  VerMiPedidoUseCase,
} from '../application/pedidos/pedidos.use-cases.js';
import { aPedidoDto } from './dto.js';

/** "Mis pedidos" del cliente: lista, detalle con estado por puesto y cancelar (FR-020). */
@ApiTags('me-orders')
@ApiBearerAuth()
@Roles('CLIENTE')
@Controller('me/orders')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
@ApiResponse({
  status: 404,
  description: '`NO_ENCONTRADO`: pedido ajeno o inexistente, idéntico (RB-01)',
  schema: ESQUEMA_ERROR,
})
export class MeOrdersController {
  constructor(
    private readonly listarMisPedidos: ListarMisPedidosUseCase,
    private readonly verMiPedido: VerMiPedidoUseCase,
    private readonly cancelarSubpedido: CancelarSubpedidoUseCase,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listarMisPedidos',
    summary: 'Pedidos del cliente, recientes primero',
  })
  async listar(
    @Query(new ZodValidationPipe(paginaSchema)) pagina: PaginaInput,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<PaginaPedidos> {
    const r = await this.listarMisPedidos.ejecutar(usuario, pagina);
    return { items: r.items.map((p) => aPedidoDto(p, false, true)), nextCursor: r.siguiente };
  }

  @Get(':orderId')
  @ApiOperation({ operationId: 'verMiPedido', summary: 'Detalle con el estado de cada puesto' })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  async ver(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<Pedido> {
    return aPedidoDto(await this.verMiPedido.ejecutar(usuario, orderId), false, true);
  }

  @Post(':orderId/sub-orders/:subOrderId/cancel')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'cancelarSubpedido',
    summary: 'Cancela un subpedido PENDIENTE y devuelve el stock (FR-016, FR-017)',
  })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  @ApiParam({ name: 'subOrderId', format: 'uuid' })
  @ApiResponse({ status: 409, description: '`TRANSICION_INVALIDA`', schema: ESQUEMA_ERROR })
  async cancelar(
    @Param('orderId') orderId: string,
    @Param('subOrderId') subOrderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Pedido> {
    return aPedidoDto(
      await this.cancelarSubpedido.ejecutar(usuario, orderId, subOrderId, ctx),
      false,
      true,
    );
  }
}
