import { Inject, Injectable } from '@nestjs/common';
import type { PagoPedido, VerificarPagoRespuesta } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { estaPagado } from '../domain/estado-pago.js';
import { AplicarPago } from './aplicar-pago.js';
import { esUuid, pedidoNoEncontrado } from './comun.js';
import {
  PAGOS_REPOSITORY,
  type PagoDelPedido,
  type PagosRepository,
} from './ports/pagos.repository.js';
import { PASARELA_PAGOS, type PasarelaPagos } from './ports/pasarela-pagos.js';

export const aPagoPedidoDto = (p: PagoDelPedido): PagoPedido => ({
  pedidoId: p.pedidoId,
  estadoPago: p.estadoPago,
  totalCents: p.totalCents,
  shippingCents: p.shippingCents,
  expiraEn: p.expiraEn ? p.expiraEn.toISOString() : null,
  reembolsos: p.reembolsos.map((r) => ({
    id: r.id,
    tipo: r.tipo,
    subpedidoId: r.subpedidoId,
    montoCents: r.montoCents,
    estado: r.estado,
    creadoEn: r.creadoEn.toISOString(),
  })),
});

/** Estado de pago, expiración y reembolsos de un pedido propio (con expiración perezosa). */
@Injectable()
export class VerPagoPedidoUseCase {
  constructor(@Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository) {}

  async ejecutar(clienteId: string, pedidoId: string): Promise<PagoDelPedido> {
    if (!esUuid(pedidoId)) throw pedidoNoEncontrado();
    return this.pagos.obtenerPagoPedido(pedidoId, clienteId);
  }
}

/** Cancela un pedido sin pagar = expiración anticipada, sin reembolso (spec 008, FR-022). */
@Injectable()
export class CancelarPedidoNoPagadoUseCase {
  constructor(@Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository) {}

  async ejecutar(
    clienteId: string,
    pedidoId: string,
    ctx: ContextoPeticion,
  ): Promise<PagoDelPedido> {
    if (!esUuid(pedidoId)) throw pedidoNoEncontrado();
    const r = await this.pagos.cancelarNoPagado(pedidoId, clienteId, ctx);
    if (r.resultado === 'NO_PAGABLE') {
      throw new ErrorDominio(
        'PEDIDO_NO_PAGABLE',
        'Este pedido ya no se puede cancelar de esta forma.',
        {
          estadoPago: r.estadoPago,
        },
      );
    }
    return this.pagos.obtenerPagoPedido(pedidoId, clienteId);
  }
}

/**
 * "Verificar pago" (fallback sin webhook, decisión 8): busca en el proveedor por `external_reference` y aplica
 * cada pago con la misma lógica idempotente del webhook. Solo el cliente dueño (otro → 404).
 */
@Injectable()
export class VerificarPagoUseCase {
  constructor(
    @Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository,
    @Inject(PASARELA_PAGOS) private readonly pasarela: PasarelaPagos,
    private readonly aplicar: AplicarPago,
  ) {}

  async ejecutar(
    clienteId: string,
    pedidoId: string,
    ctx: ContextoPeticion,
  ): Promise<VerificarPagoRespuesta> {
    if (!esUuid(pedidoId)) throw pedidoNoEncontrado();
    // Propiedad antes de salir al proveedor (ajeno → 404 sin consultar nada). SIN expirar: un pago aprobado a tiempo
    // no debe perderse porque la verificación llegó tarde; la expiración se aplica al leer el resultado final.
    await this.pagos.obtenerPagoPedido(pedidoId, clienteId, false);

    const encontrados = await this.pasarela.buscarPagosPorReferencia(pedidoId);
    // Del más antiguo al más reciente: un rechazo anterior no pisa a un pago aprobado posterior.
    const ordenados = [...encontrados].sort((a, b) => Number(a.id) - Number(b.id));
    for (const pago of ordenados) {
      await this.aplicar.ejecutar(pedidoId, pago, ctx);
    }
    const actual = await this.pagos.obtenerPagoPedido(pedidoId, clienteId);
    return {
      estadoPago: actual.estadoPago,
      pagado: actual.estadoPago === 'PAGADO' || actual.estadoPago === 'REEMBOLSADO_PARCIAL',
      pagoEnProceso: ordenados.some((p) =>
        ['pending', 'in_process', 'authorized'].includes(p.status),
      ),
    };
  }
}

export { estaPagado };
