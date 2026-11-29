import { Inject, Injectable } from '@nestjs/common';
import type { IniciarPagoRespuesta } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { pedidoNoEncontrado, esUuid } from './comun.js';
import {
  PAGOS_REPOSITORY,
  type PagosRepository,
  type ResultadoPreparar,
} from './ports/pagos.repository.js';
import {
  PASARELA_PAGOS,
  type DatosPreferencia,
  type PasarelaPagos,
} from './ports/pasarela-pagos.js';

type PedidoPagable = Extract<ResultadoPreparar, { resultado: 'OK' }>;

/** Título del ítem de un subpedido: "Puesto <código> – <n> productos" (spec 008, decisión 2). */
export const tituloDePuesto = (codigo: string, productos: number): string =>
  `Puesto ${codigo} – ${productos} ${productos === 1 ? 'producto' : 'productos'}`;

/** Arma la preferencia del pedido: un ítem por subpedido más el envío (si lo hay). */
export function armarPreferencia(
  pedido: PedidoPagable,
  config: Pick<AppConfig, 'MP_NOTIFICATION_URL' | 'FRONT_URL_PAGO_RESULTADO'>,
): DatosPreferencia {
  const retorno = `${(config.FRONT_URL_PAGO_RESULTADO ?? '').replace(/\/$/, '')}/${pedido.pedidoId}/resultado-pago`;
  const items = pedido.subpedidos.map((s) => ({
    id: s.id,
    titulo: tituloDePuesto(s.codigo, s.productos),
    precioCents: s.subtotalCents,
  }));
  if (pedido.shippingCents > 0) {
    items.push({ id: 'envio', titulo: 'Envío', precioCents: pedido.shippingCents });
  }
  return {
    pedidoId: pedido.pedidoId,
    items,
    expiraEn: pedido.expiraEn,
    notificationUrl: config.MP_NOTIFICATION_URL ?? '',
    backUrls: { success: retorno, failure: retorno, pending: retorno },
  };
}

/**
 * "Pagar": crea (o reutiliza) la única preferencia del pedido y devuelve la dirección a la que redirigir.
 * El fallo del proveedor deja el pedido pagable mientras no venza (principio X).
 */
@Injectable()
export class PrepararPagoUseCase {
  constructor(
    @Inject(PAGOS_REPOSITORY) private readonly pagos: PagosRepository,
    @Inject(PASARELA_PAGOS) private readonly pasarela: PasarelaPagos,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async ejecutar(
    clienteId: string,
    pedidoId: string,
    ctx: ContextoPeticion,
  ): Promise<IniciarPagoRespuesta> {
    if (!esUuid(pedidoId)) throw pedidoNoEncontrado();
    const pedido = await this.pagos.prepararPago(pedidoId, clienteId, ctx);
    if (pedido.resultado !== 'OK') {
      if (pedido.resultado === 'EXPIRADO') {
        throw new ErrorDominio('PEDIDO_EXPIRADO', 'El tiempo para pagar este pedido terminó.');
      }
      throw new ErrorDominio('PEDIDO_NO_PAGABLE', 'Este pedido no se puede pagar.', {
        estadoPago: pedido.estadoPago,
      });
    }
    if (pedido.preferencia) {
      return {
        urlPago: pedido.preferencia.sandboxInitPoint,
        expiraEn: pedido.expiraEn.toISOString(),
        reutilizada: true,
      };
    }
    const creada = await this.pasarela.crearPreferencia(armarPreferencia(pedido, this.config));
    // La primera preferencia guardada gana: si otra petición se adelantó, se devuelve la suya.
    const guardada = await this.pagos.registrarPreferencia(pedido.pedidoId, creada, ctx);
    return {
      urlPago: guardada.sandboxInitPoint,
      expiraEn: pedido.expiraEn.toISOString(),
      reutilizada: guardada.reutilizada,
    };
  }
}
