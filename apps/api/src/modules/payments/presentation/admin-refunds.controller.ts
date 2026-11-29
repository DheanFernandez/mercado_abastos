import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ESTADOS_REEMBOLSO, type EstadoReembolso, type ReembolsoAdmin } from '@mercado/shared';
import { z } from 'zod';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
import {
  aReembolsoAdminDto,
  ListarReembolsosAdminUseCase,
  ReintentarReembolsoUseCase,
} from '../application/reembolsos-admin.use-cases.js';

const filtroSchema = z.object({ estado: z.enum(ESTADOS_REEMBOLSO).optional() });

/** Reembolsos para el admin: lista (FALLIDOS por defecto) y "Reintentar" (spec 008, FR-016). */
@ApiTags('payments')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin/refunds')
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class AdminRefundsController {
  constructor(
    private readonly listar: ListarReembolsosAdminUseCase,
    private readonly reintentar: ReintentarReembolsoUseCase,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listarReembolsosAdmin',
    summary: 'Reembolsos (por defecto FALLIDOS y SOLICITADOS atascados)',
  })
  async lista(
    @Query(new ZodValidationPipe(filtroSchema)) filtro: { estado?: EstadoReembolso },
  ): Promise<ReembolsoAdmin[]> {
    return (await this.listar.ejecutar(filtro.estado)).map(aReembolsoAdminDto);
  }

  @Post(':id/reintentar')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'reintentarReembolso',
    summary: 'Reintenta un reembolso FALLIDO con la misma clave de idempotencia',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({
    status: 409,
    description: '`TRANSICION_INVALIDA` si ya está COMPLETADO',
    schema: ESQUEMA_ERROR,
  })
  async reintentarUno(
    @Param('id') id: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<ReembolsoAdmin> {
    return aReembolsoAdminDto(await this.reintentar.ejecutar(usuario.id, id, ctx));
  }
}
