import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { PAGOS_REPOSITORY, type PagosRepository } from './ports/pagos.repository.js';
import { PASARELA_PAGOS, type PasarelaPagos } from './ports/pasarela-pagos.js';

/**
 * Ejecuta en el proveedor los reembolsos que una transacción dejó SOLICITADO (patrón de bandeja de salida,
 * research R6). Se llama DESPUÉS de confirmar. Nunca lanza: si el proveedor falla, el reembolso queda FALLIDO con
 * un código sanitizado y el admin lo reintenta; el rechazo o la cancelación que lo causó ya está confirmado
 * (principio X).
 */
@Injectable()
export class EjecutarReembolsosUseCase {
  private readonly log = new Logger(EjecutarReembolsosUseCase.name);

  constructor(
    @Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository,
    @Inject(PASARELA_PAGOS) private readonly pasarela: PasarelaPagos,
  ) {}

  async ejecutar(ids: string[], ctx: ContextoPeticion): Promise<void> {
    for (const id of ids) {
      await this.uno(id, ctx);
    }
  }

  private async uno(id: string, ctx: ContextoPeticion): Promise<void> {
    try {
      const reembolso = await this.pagos.obtenerReembolso(id);
      if (!reembolso || reembolso.estado !== 'SOLICITADO') return;
      try {
        const { mpRefundId } = await this.pasarela.reembolsar({
          mpPaymentId: reembolso.mpPaymentId,
          montoCents: reembolso.montoCents,
          claveIdempotencia: reembolso.claveIdempotencia,
        });
        await this.pagos.completarReembolso(id, mpRefundId, ctx);
      } catch (error) {
        const codigo =
          error instanceof ErrorDominio && error.codigo === 'PAGO_PROVEEDOR_NO_DISPONIBLE'
            ? 'PROVEEDOR_NO_DISPONIBLE'
            : 'ERROR';
        await this.pagos.fallarReembolso(id, codigo, ctx);
      }
    } catch (error) {
      // Un fallo de BD aquí no debe romper la operación ya confirmada; queda SOLICITADO y se puede reintentar.
      this.log.error(
        `No se pudo ejecutar el reembolso ${id}: ${error instanceof Error ? error.name : 'error'}`,
      );
    }
  }
}
