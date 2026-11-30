import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { filtroResumenSchema, type FiltroResumenInput, type ResumenAdmin } from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
import {
  DesbloquearEntregaUseCase,
  LiberarPedidoUseCase,
  ResumenAdminUseCase,
} from '../application/entregas/entregas.use-cases.js';
import { aResumenAdminDto } from './dto-entregas.js';

/** Resumen financiero y operativo del admin, y sus dos acciones sobre pedidos con repartidor (spec 009, FR-012, FR-013). */
@ApiTags('admin-delivery')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class AdminDeliveryController {
  constructor(
    private readonly resumen: ResumenAdminUseCase,
    private readonly liberar: LiberarPedidoUseCase,
    private readonly desbloquear: DesbloquearEntregaUseCase,
  ) {}

  @Get('summary')
  @ApiOperation({
    operationId: 'resumenAdmin',
    summary:
      'Cobrado, reembolsado, pagado a puestos, ganancia por repartidor, sin repartidor y atascados',
  })
  async ver(
    @Query(new ZodValidationPipe(filtroResumenSchema)) filtro: FiltroResumenInput,
  ): Promise<ResumenAdmin> {
    return aResumenAdminDto(await this.resumen.ejecutar(filtro.from, filtro.to));
  }

  @Post('orders/:orderId/release')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'liberarAsignacion',
    summary: 'Libera la asignación del repartidor si nada se recogió',
  })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`OPERACION_NO_PERMITIDA`', schema: ESQUEMA_ERROR })
  async liberarAsignacion(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<void> {
    await this.liberar.ejecutar(usuario, orderId, ctx);
  }

  @Post('orders/:orderId/unlock-delivery')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'desbloquearEntrega',
    summary: 'Libera el bloqueo de entrega tras 5 PIN incorrectos',
  })
  @ApiParam({ name: 'orderId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`OPERACION_NO_PERMITIDA`', schema: ESQUEMA_ERROR })
  async desbloquearEntrega(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<void> {
    await this.desbloquear.ejecutar(usuario, orderId, ctx);
  }
}
