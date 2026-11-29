import { Inject, Injectable } from '@nestjs/common';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { EjecutarReembolsosUseCase } from './ejecutar-reembolsos.use-case.js';
import {
  PAGOS_REPOSITORY,
  type PagosRepository,
  type ResultadoRegistrarPago,
} from './ports/pagos.repository.js';
import type { PagoProveedor } from './ports/pasarela-pagos.js';

/**
 * Aplica un pago que el proveedor acaba de informar (la única fuente de verdad) a su pedido. Lo comparten el
 * webhook y "verificar pago": misma lógica idempotente (spec 008, decisión 8). Si la función SQL deja un
 * reembolso SOLICITADO (pago duplicado o tardío), se ejecuta tras confirmar.
 */
@Injectable()
export class AplicarPago {
  constructor(
    @Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository,
    private readonly reembolsos: EjecutarReembolsosUseCase,
  ) {}

  async ejecutar(
    pedidoId: string,
    pago: PagoProveedor,
    ctx: ContextoPeticion,
  ): Promise<ResultadoRegistrarPago> {
    const resultado = await this.pagos.registrarPago(
      {
        pedidoId,
        mpPaymentId: pago.id,
        status: pago.status,
        statusDetail: pago.statusDetail,
        montoCents: pago.montoCents,
        moneda: pago.moneda,
        aprobadoEn: pago.aprobadoEn,
      },
      ctx,
    );
    if (resultado.reembolsoId) {
      await this.reembolsos.ejecutar([resultado.reembolsoId], ctx);
    }
    return resultado;
  }
}
