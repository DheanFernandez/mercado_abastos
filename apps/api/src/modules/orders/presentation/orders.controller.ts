import { Body, Controller, Get, Headers, HttpCode, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  cotizarInputSchema,
  crearPedidoSchema,
  filtroPedidosAdminSchema,
  type Cotizacion,
  type CotizarInput,
  type CrearPedidoInput,
  type FiltroPedidosAdminInput,
  type PaginaPedidos,
  type Pedido,
} from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { AppException } from '../../../common/http/app-exception.js';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
import { LimitePorIp, LimitePorUsuario } from '../../auth/presentation/guards/limite-ip.guard.js';
import {
  CotizarPedidoUseCase,
  CrearPedidoUseCase,
  ListarPedidosAdminUseCase,
} from '../application/pedidos/pedidos.use-cases.js';
import { aPedidoDto } from './dto.js';

const claveSchema = z.uuid({ error: 'La clave de confirmación debe ser un UUID.' });

/** Pedidos: el cliente los crea (RB-03, idempotente) y el admin los lista en solo lectura (FR-009, FR-022). */
@ApiTags('orders')
@ApiBearerAuth()
@Controller('orders')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class OrdersController {
  constructor(
    private readonly crearPedido: CrearPedidoUseCase,
    private readonly cotizarPedido: CotizarPedidoUseCase,
    private readonly listarPedidos: ListarPedidosAdminUseCase,
  ) {}

  @Post()
  @Roles('CLIENTE')
  @LimitePorIp('pedido_ip')
  @LimitePorUsuario('pedido')
  @HttpCode(201)
  @ApiOperation({
    operationId: 'crearPedido',
    summary: 'Crea el pedido y descuenta el stock de todos los ítems o de ninguno (RB-03)',
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'UUID por intento' })
  @ApiResponse({ status: 201, description: 'Pedido creado' })
  @ApiResponse({ status: 200, description: 'La misma clave ya había creado este pedido' })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description:
      '`STOCK_INSUFICIENTE` (details.productos) u `OPERACION_NO_PERMITIDA` (details.regla)',
    schema: ESQUEMA_ERROR,
  })
  async crear(
    @Headers('idempotency-key') claveCruda: string | undefined,
    @Body(new ZodValidationPipe(crearPedidoSchema)) cuerpo: CrearPedidoInput,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Pedido> {
    const clave = claveSchema.safeParse(claveCruda);
    if (!clave.success) {
      throw new AppException('VALIDACION', 'Revisa los datos ingresados.', {
        details: {
          campos: [
            {
              campo: 'Idempotency-Key',
              mensaje:
                claveCruda === undefined
                  ? 'Falta la cabecera Idempotency-Key.'
                  : 'La cabecera Idempotency-Key debe ser un UUID.',
            },
          ],
        },
      });
    }
    const { pedido, creado } = await this.crearPedido.ejecutar(usuario, clave.data, cuerpo, ctx);
    res.status(creado ? 201 : 200);
    return aPedidoDto(pedido);
  }

  // Antes de cualquier ruta con parámetro: `cotizar` no es un id.
  @Post('cotizar')
  @Roles('CLIENTE')
  @LimitePorUsuario('cotizar')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'cotizarPedido',
    summary:
      'Subtotales por puesto, envío y total con la misma regla que crear el pedido; no reserva stock (spec 011)',
  })
  @ApiResponse({ status: 200, description: 'Cotización' })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description:
      '`STOCK_INSUFICIENTE` (details.productos) u `OPERACION_NO_PERMITIDA` (details.regla)',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 429, description: '`DEMASIADAS_PETICIONES`', schema: ESQUEMA_ERROR })
  cotizar(
    @Body(new ZodValidationPipe(cotizarInputSchema)) cuerpo: CotizarInput,
  ): Promise<Cotizacion> {
    return this.cotizarPedido.ejecutar(cuerpo);
  }

  @Get()
  @Roles('ADMIN')
  @ApiOperation({
    operationId: 'listarTodosLosPedidos',
    summary:
      'Todos los pedidos, solo lectura; filtro `code` por código de pedido (FR-022, spec 011)',
  })
  async listar(
    @Query(new ZodValidationPipe(filtroPedidosAdminSchema)) filtros: FiltroPedidosAdminInput,
  ): Promise<PaginaPedidos> {
    const r = await this.listarPedidos.ejecutar(filtros);
    return { items: r.items.map((p) => aPedidoDto(p, true)), nextCursor: r.siguiente };
  }
}
