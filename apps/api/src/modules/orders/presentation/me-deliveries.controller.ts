import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  entregarSchema,
  type EntregarInput,
  type EntregaRepartidor,
  type MisEntregas,
  type PaginaDisponibles,
} from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR, esquemaOpenApi } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
import {
  EntregarPedidoUseCase,
  ListarDisponiblesUseCase,
  ListarMisEntregasUseCase,
  RecogerSubpedidoUseCase,
  TomarPedidoUseCase,
  VerEntregaUseCase,
} from '../application/entregas/entregas.use-cases.js';
import { aDisponibleDto, aEntregaDto, aMisEntregasDto } from './dto-entregas.js';

/**
 * Entregas del repartidor (spec 009): ve los pedidos disponibles y los suyos. Un pedido de otro repartidor o
 * inexistente responde un 404 idéntico (RB-01); nunca recibe datos de pago ni el PIN (FR-014).
 */
@ApiTags('me-deliveries')
@ApiBearerAuth()
@Roles('REPARTIDOR')
@Controller('me/deliveries')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class MeDeliveriesController {
  constructor(
    private readonly disponibles: ListarDisponiblesUseCase,
    private readonly misEntregas: ListarMisEntregasUseCase,
    private readonly verEntrega: VerEntregaUseCase,
    private readonly tomarPedido: TomarPedidoUseCase,
    private readonly recogerSubpedido: RecogerSubpedidoUseCase,
    private readonly entregarPedido: EntregarPedidoUseCase,
  ) {}

  // `available` va antes de `:orderId` para que no se interprete como un id.
  @Get('available')
  @ApiOperation({
    operationId: 'listarPedidosDisponibles',
    summary: 'Pedidos pagados sin repartidor, los más antiguos primero',
  })
  async listarDisponibles(): Promise<PaginaDisponibles> {
    return { items: (await this.disponibles.ejecutar()).map(aDisponibleDto) };
  }

  @Get()
  @ApiOperation({
    operationId: 'listarMisEntregas',
    summary: 'Pedidos del repartidor (activos primero) y su ganancia acumulada',
  })
  async listar(@UsuarioActual() usuario: UsuarioAutenticado): Promise<MisEntregas> {
    return aMisEntregasDto(await this.misEntregas.ejecutar(usuario));
  }

  @Get(':orderId')
  @ApiOperation({ operationId: 'verEntrega', summary: 'Detalle de un pedido del repartidor' })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  async ver(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<EntregaRepartidor> {
    return aEntregaDto(await this.verEntrega.ejecutar(usuario, orderId));
  }

  @Post(':orderId/take')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'tomarPedido',
    summary: 'Toma un pedido disponible (atómico; máximo de pedidos activos por repartidor)',
  })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`PEDIDO_YA_ASIGNADO` o `LIMITE_ENTREGAS_ACTIVAS`',
    schema: ESQUEMA_ERROR,
  })
  async tomar(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<EntregaRepartidor> {
    return aEntregaDto(await this.tomarPedido.ejecutar(usuario, orderId, ctx));
  }

  @Post(':orderId/sub-orders/:subOrderId/pickup')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'recogerSubpedido',
    summary: 'LISTO → RECOGIDO y registra la liquidación del puesto',
  })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  @ApiParam({ name: 'subOrderId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`TRANSICION_INVALIDA`', schema: ESQUEMA_ERROR })
  async recoger(
    @Param('orderId') orderId: string,
    @Param('subOrderId') subOrderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<EntregaRepartidor> {
    return aEntregaDto(await this.recogerSubpedido.ejecutar(usuario, orderId, subOrderId, ctx));
  }

  @Post(':orderId/deliver')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'entregarPedido',
    summary: 'Entrega el pedido con el PIN del cliente (5 intentos)',
  })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(entregarSchema) })
  @ApiResponse({
    status: 400,
    description: '`VALIDACION` o `PIN_INCORRECTO`',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`ENTREGA_NO_LISTA`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 423, description: '`ENTREGA_BLOQUEADA`', schema: ESQUEMA_ERROR })
  async entregar(
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(entregarSchema)) cuerpo: EntregarInput,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<EntregaRepartidor> {
    return aEntregaDto(await this.entregarPedido.ejecutar(usuario, orderId, cuerpo.pin, ctx));
  }
}
