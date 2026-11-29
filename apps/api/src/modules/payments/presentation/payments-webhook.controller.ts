import { Controller, Headers, HttpCode, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { Publico } from '../../auth/presentation/decorators/publico.decorator.js';
import { LimitePorIp } from '../../auth/presentation/guards/limite-ip.guard.js';
import { ProcesarWebhookUseCase } from '../application/procesar-webhook.use-case.js';

/** Texto de un parámetro de query: acepta `data.id` literal o anidado (`data[id]`) según el parser de query. */
function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : undefined;
}

function dataId(query: Record<string, unknown>): string | undefined {
  const anidado = query.data;
  if (typeof anidado === 'object' && anidado !== null) {
    return texto((anidado as Record<string, unknown>).id);
  }
  return texto(query['data.id']);
}

/**
 * Notificaciones de Mercado Pago (spec 008, decisión 6). Público: no hay sesión, la autenticidad la da la firma
 * (HMAC-SHA256 con `MP_WEBHOOK_SECRET`) y el límite por IP. No se confía en el cuerpo.
 */
@ApiTags('payments')
@Controller('payments')
export class PaymentsWebhookController {
  constructor(private readonly procesar: ProcesarWebhookUseCase) {}

  @Post('webhook')
  @Publico()
  @LimitePorIp('pagos_webhook')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'webhookPagos',
    summary: 'Notificación de pago de Mercado Pago (pública, con firma)',
  })
  @ApiResponse({ status: 200, description: 'Procesado, repetido o ignorado' })
  @ApiResponse({ status: 401, description: '`FIRMA_WEBHOOK_INVALIDA`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 502,
    description: '`PAGO_PROVEEDOR_NO_DISPONIBLE`: Mercado Pago reintenta',
    schema: ESQUEMA_ERROR,
  })
  async recibir(
    @Query() query: Record<string, unknown>,
    @Headers('x-signature') xSignature: string | undefined,
    @Headers('x-request-id') xRequestId: string | undefined,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<{ estado: string }> {
    const estado = await this.procesar.ejecutar(
      {
        xSignature,
        xRequestId,
        dataId: dataId(query),
        tipo: texto(query.type) ?? texto(query.topic),
      },
      ctx,
    );
    return { estado };
  }
}
