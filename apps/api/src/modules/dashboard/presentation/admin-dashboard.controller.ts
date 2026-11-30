import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import type { Dashboard } from '../application/dashboard.js';
import { ConsultarDashboardUseCase } from '../application/consultar-dashboard.use-case.js';

const dia = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa el formato AAAA-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Fecha inválida');
const filtroSchema = z.object({ desde: dia.optional(), hasta: dia.optional() });

/** Tablero del admin: informe de solo lectura (ventas, pedidos, tops y ganancia de repartidores). */
@ApiTags('dashboard')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin/dashboard')
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class AdminDashboardController {
  constructor(private readonly consultar: ConsultarDashboardUseCase) {}

  @Get()
  @ApiOperation({
    operationId: 'verDashboardAdmin',
    summary: 'Indicadores del rango (días de Lima, ambos incluidos; por defecto los últimos 7)',
  })
  ver(
    @Query(new ZodValidationPipe(filtroSchema)) filtro: { desde?: string; hasta?: string },
  ): Promise<Dashboard> {
    return this.consultar.ejecutar(filtro.desde, filtro.hasta);
  }
}
