import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { IniciarPagoRespuesta, PagoPedido, VerificarPagoRespuesta } from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
import { LimitePorUsuario } from '../../auth/presentation/guards/limite-ip.guard.js';
import {
  aPagoPedidoDto,
  CancelarPedidoNoPagadoUseCase,
  VerificarPagoUseCase,
  VerPagoPedidoUseCase,
} from '../application/pagos-cliente.use-cases.js';
import { PrepararPagoUseCase } from '../application/preparar-pago.use-case.js';

/** Pago de un pedido del cliente: pagar, verificar, ver estado y cancelar sin pagar (spec 008). */
@ApiTags('payments')
@ApiBearerAuth()
@Roles('CLIENTE')
@Controller('orders/:orderId')
@ApiParam({ name: 'orderId', format: 'uuid' })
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
export class OrderPaymentsController {
  constructor(
    private readonly preparar: PrepararPagoUseCase,
    private readonly verificar: VerificarPagoUseCase,
    private readonly ver: VerPagoPedidoUseCase,
    private readonly cancelar: CancelarPedidoNoPagadoUseCase,
  ) {}

  @Post('pagar')
  @LimitePorUsuario('pagos_preferencia')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'iniciarPago',
    summary: 'Crea (o reutiliza) la preferencia de pago y devuelve la dirección a la que redirigir',
  })
  @ApiResponse({
    status: 409,
    description: '`PEDIDO_EXPIRADO` o `PEDIDO_NO_PAGABLE`',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({
    status: 502,
    description: '`PAGO_PROVEEDOR_NO_DISPONIBLE`',
    schema: ESQUEMA_ERROR,
  })
  async pagar(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<IniciarPagoRespuesta> {
    return this.preparar.ejecutar(usuario.id, orderId, ctx);
  }

  @Post('verificar-pago')
  @LimitePorUsuario('pagos_verificar')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'verificarPago',
    summary:
      'Consulta al proveedor por external_reference y aplica la misma lógica idempotente que el webhook',
  })
  @ApiResponse({
    status: 502,
    description: '`PAGO_PROVEEDOR_NO_DISPONIBLE`',
    schema: ESQUEMA_ERROR,
  })
  async verificarPago(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<VerificarPagoRespuesta> {
    return this.verificar.ejecutar(usuario.id, orderId, ctx);
  }

  @Get('pago')
  @ApiOperation({
    operationId: 'verPagoPedido',
    summary: 'Estado de pago, expiración y reembolsos de un pedido propio',
  })
  async pago(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<PagoPedido> {
    return aPagoPedidoDto(await this.ver.ejecutar(usuario.id, orderId));
  }

  @Post('cancelar')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'cancelarPedidoNoPagado',
    summary: 'Cancela un pedido sin pagar (expiración anticipada, sin reembolso)',
  })
  @ApiResponse({ status: 409, description: '`PEDIDO_NO_PAGABLE`', schema: ESQUEMA_ERROR })
  async cancelarPedido(
    @Param('orderId') orderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<PagoPedido> {
    return aPagoPedidoDto(await this.cancelar.ejecutar(usuario.id, orderId, ctx));
  }
}
