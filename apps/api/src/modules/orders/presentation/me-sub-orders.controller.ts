import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  filtroBandejaSchema,
  rechazoSchema,
  type FiltroBandejaInput,
  type PaginaSubpedidos,
  type RechazoInput,
  type Subpedido,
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
  BandejaComercianteUseCase,
  CambiarEstadoComercianteUseCase,
  VerSubpedidoComercianteUseCase,
} from '../application/pedidos/pedidos.use-cases.js';
import { aSubpedidoDto } from './dto.js';

/**
 * Bandeja del comerciante: subpedidos de SUS puestos (FR-021). Un subpedido de otro puesto o inexistente
 * responde un 404 idéntico (RB-01); la propiedad se resuelve en la función SQL, en el mismo bloqueo.
 */
@ApiTags('me-sub-orders')
@ApiBearerAuth()
@Roles('COMERCIANTE')
@Controller('me/sub-orders')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class MeSubOrdersController {
  constructor(
    private readonly bandeja: BandejaComercianteUseCase,
    private readonly verSubpedido: VerSubpedidoComercianteUseCase,
    private readonly cambiarEstado: CambiarEstadoComercianteUseCase,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listarSubpedidosDelComerciante',
    summary: 'Subpedidos de sus puestos, filtrables por estado',
  })
  async listar(
    @Query(new ZodValidationPipe(filtroBandejaSchema)) filtros: FiltroBandejaInput,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<PaginaSubpedidos> {
    const r = await this.bandeja.ejecutar(usuario, {
      estado: filtros.status,
      puestoId: filtros.stallId,
      pagina: { after: filtros.after, limit: filtros.limit },
    });
    return { items: r.items.map((s) => aSubpedidoDto(s, true)), nextCursor: r.siguiente };
  }

  @Get(':subOrderId')
  @ApiOperation({ operationId: 'verSubpedido', summary: 'Detalle de un subpedido de su puesto' })
  @ApiParam({ name: 'subOrderId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  async ver(
    @Param('subOrderId') subOrderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<Subpedido> {
    return aSubpedidoDto(await this.verSubpedido.ejecutar(usuario, subOrderId), true);
  }

  @Post(':subOrderId/accept')
  @HttpCode(200)
  @ApiOperation({ operationId: 'aceptarSubpedido', summary: 'PENDIENTE → ACEPTADO' })
  @ApiParam({ name: 'subOrderId', format: 'uuid' })
  @ApiResponse({ status: 409, description: '`TRANSICION_INVALIDA`', schema: ESQUEMA_ERROR })
  async aceptar(
    @Param('subOrderId') subOrderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Subpedido> {
    return aSubpedidoDto(
      await this.cambiarEstado.ejecutar(usuario, subOrderId, 'ACEPTAR', null, ctx),
      true,
    );
  }

  @Post(':subOrderId/reject')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'rechazarSubpedido',
    summary: 'PENDIENTE → RECHAZADO con motivo; devuelve el stock',
  })
  @ApiParam({ name: 'subOrderId', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(rechazoSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`TRANSICION_INVALIDA`', schema: ESQUEMA_ERROR })
  async rechazar(
    @Param('subOrderId') subOrderId: string,
    @Body(new ZodValidationPipe(rechazoSchema)) cuerpo: RechazoInput,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Subpedido> {
    return aSubpedidoDto(
      await this.cambiarEstado.ejecutar(usuario, subOrderId, 'RECHAZAR', cuerpo.reason, ctx),
      true,
    );
  }

  @Post(':subOrderId/ready')
  @HttpCode(200)
  @ApiOperation({ operationId: 'marcarSubpedidoListo', summary: 'ACEPTADO → LISTO' })
  @ApiParam({ name: 'subOrderId', format: 'uuid' })
  @ApiResponse({ status: 409, description: '`TRANSICION_INVALIDA`', schema: ESQUEMA_ERROR })
  async listo(
    @Param('subOrderId') subOrderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Subpedido> {
    return aSubpedidoDto(
      await this.cambiarEstado.ejecutar(usuario, subOrderId, 'MARCAR_LISTO', null, ctx),
      true,
    );
  }

  @Post(':subOrderId/deliver')
  @HttpCode(200)
  @ApiOperation({ operationId: 'entregarSubpedido', summary: 'LISTO → ENTREGADO' })
  @ApiParam({ name: 'subOrderId', format: 'uuid' })
  @ApiResponse({ status: 409, description: '`TRANSICION_INVALIDA`', schema: ESQUEMA_ERROR })
  async entregar(
    @Param('subOrderId') subOrderId: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Subpedido> {
    return aSubpedidoDto(
      await this.cambiarEstado.ejecutar(usuario, subOrderId, 'ENTREGAR', null, ctx),
      true,
    );
  }
}
