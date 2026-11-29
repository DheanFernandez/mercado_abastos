import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { AUDIT_RECORDER, type AuditRecorder } from '../../audit/application/audit-recorder.port.js';
import { validarFirma } from '../domain/firma-webhook.js';
import { AplicarPago } from './aplicar-pago.js';
import { esUuid } from './comun.js';
import { PAGOS_REPOSITORY, type PagosRepository } from './ports/pagos.repository.js';
import { PASARELA_PAGOS, type PasarelaPagos } from './ports/pasarela-pagos.js';

export interface EntradaWebhook {
  xSignature: string | undefined;
  xRequestId: string | undefined;
  /** `data.id` de la query. */
  dataId: string | undefined;
  /** `type` de la query (o del cuerpo): solo se procesa `payment`. */
  tipo: string | undefined;
}

export type SalidaWebhook = 'PROCESADO' | 'REPETIDO' | 'IGNORADO';

/**
 * Notificación de pago de Mercado Pago (spec 008, decisión 6). Valida la firma, registra el evento
 * (idempotente por `x-request-id`), NO confía en el cuerpo: consulta el pago al proveedor y aplica esa respuesta.
 * Si el proveedor no está disponible el error sube (502) y el evento queda sin procesar: Mercado Pago reintenta.
 */
@Injectable()
export class ProcesarWebhookUseCase {
  private readonly log = new Logger(ProcesarWebhookUseCase.name);

  constructor(
    @Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository,
    @Inject(PASARELA_PAGOS) private readonly pasarela: PasarelaPagos,
    @Inject(AUDIT_RECORDER) private readonly auditoria: AuditRecorder,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly aplicar: AplicarPago,
  ) {}

  async ejecutar(entrada: EntradaWebhook, ctx: ContextoPeticion): Promise<SalidaWebhook> {
    // Mercado Pago también avisa de `merchant_order` y del formato IPN: no cambian nada y no traen firma
    // válida. Se responde 200 (sin reintentos) sin validar firma ni tocar datos. Solo `payment` exige firma.
    if (entrada.tipo !== 'payment') {
      this.log.log(`webhook ignorado: tipo=${(entrada.tipo ?? 'ausente').slice(0, 40)}`);
      return 'IGNORADO';
    }

    const firma = validarFirma({
      xSignature: entrada.xSignature,
      xRequestId: entrada.xRequestId,
      dataId: entrada.dataId,
      secreto: this.config.MP_WEBHOOK_SECRET ?? '',
      ahoraMs: Date.now(),
    });
    // Sin secreto configurado (modo deshabilitado) ninguna firma puede ser válida.
    if (!firma.valida || !this.config.MP_WEBHOOK_SECRET) {
      this.log.warn(
        `webhook rechazado: firma inválida (motivo=${firma.valida ? 'FIRMA' : firma.motivo}, requestId=${ctx.requestId})`,
      );
      await this.auditoria.registrar({
        accion: 'WEBHOOK_FIRMA_INVALIDA',
        entidadTipo: 'WEBHOOK',
        entidadId: (entrada.xRequestId ?? 'sin-request-id').slice(0, 100),
        resultado: 'RECHAZADO',
        detalles: { motivo: firma.valida ? 'FIRMA' : firma.motivo },
        ip: ctx.ip,
        requestId: ctx.requestId,
      });
      throw new ErrorDominio('FIRMA_WEBHOOK_INVALIDA', 'La notificación no es válida.');
    }

    const requestId = entrada.xRequestId!.trim();
    const dataId = entrada.dataId!.trim().toLowerCase();
    const evento = await this.pagos.registrarEventoWebhook(requestId, dataId, 'payment');
    if (!evento.nuevo && evento.procesado) return 'REPETIDO';

    // La verdad es la respuesta del proveedor, nunca el cuerpo de la notificación.
    let pago;
    try {
      pago = await this.pasarela.obtenerPago(dataId);
    } catch (error) {
      this.log.warn(
        `webhook: no se pudo consultar el pago ${dataId.slice(0, 40)} (no encontrado o proveedor caído)`,
      );
      throw error;
    }

    if (!pago.referenciaExterna || !esUuid(pago.referenciaExterna)) {
      this.log.warn(`webhook: pago ${pago.id.slice(0, 40)} sin referencia de pedido válida`);
      await this.auditoria.registrar({
        accion: 'PAGO_INCIDENCIA',
        entidadTipo: 'PAGO',
        entidadId: pago.id.slice(0, 100),
        resultado: 'RECHAZADO',
        detalles: { pedidoId: null, mpPaymentId: pago.id.slice(0, 100), motivo: 'REFERENCIA' },
        ip: ctx.ip,
        requestId: ctx.requestId,
      });
      await this.pagos.marcarEventoProcesado(requestId, 'INCIDENCIA');
      return 'PROCESADO';
    }

    const resultado = await this.aplicar.ejecutar(pago.referenciaExterna, pago, ctx);
    if (resultado.resultado === 'INCIDENCIA') {
      this.log.warn(
        `webhook: incidencia al aplicar el pago ${pago.id.slice(0, 40)} (pedido no pagable, monto o moneda distintos)`,
      );
    }
    const etiqueta =
      resultado.resultado === 'INCIDENCIA'
        ? 'INCIDENCIA'
        : resultado.resultado === 'SIN_CAMBIO' || resultado.resultado === 'REGISTRADO'
          ? 'NO_OP'
          : 'APLICADO';
    await this.pagos.marcarEventoProcesado(requestId, etiqueta);
    return 'PROCESADO';
  }
}
