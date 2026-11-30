import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import type { RespuestaAsistente } from '../application/asistente.js';
import { AsistenteComprasUseCase } from '../application/asistente.use-case.js';
import { LimiteAsistenteGuard } from './limite-asistente.guard.js';

const cuerpoSchema = z.object({ texto: z.string().trim().min(3).max(300) });

/** Asistente de compras con IA: sugiere productos del catálogo para lo que el cliente quiere preparar. */
@ApiTags('ai')
@ApiBearerAuth()
@Roles('CLIENTE')
@Controller('ai/asistente')
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class AsistenteController {
  constructor(private readonly asistente: AsistenteComprasUseCase) {}

  @Get('estado')
  @ApiOperation({ operationId: 'estadoAsistente', summary: '¿Está configurado el asistente?' })
  estado(): { disponible: boolean } {
    return { disponible: this.asistente.disponible };
  }

  @Post()
  @HttpCode(200)
  @UseGuards(LimiteAsistenteGuard)
  @ApiOperation({
    operationId: 'consultarAsistente',
    summary: 'Sugiere productos (10 por minuto por usuario)',
  })
  @ApiResponse({ status: 429, description: '`DEMASIADAS_PETICIONES`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 503,
    description: '`SERVICIO_NO_DISPONIBLE` (sin GEMINI_API_KEY o IA caída)',
    schema: ESQUEMA_ERROR,
  })
  consultar(
    @Body(new ZodValidationPipe(cuerpoSchema)) cuerpo: { texto: string },
  ): Promise<RespuestaAsistente> {
    return this.asistente.ejecutar(cuerpo.texto);
  }
}
