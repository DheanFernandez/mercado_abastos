import type { ContextoPeticion } from '../../../../common/contexto.js';
import type {
  DisponibleDetalle,
  EntregaDetalle,
  ResultadoEntrega,
  ResumenEntregasRepartidor,
  ResumenOperativo,
} from '../../domain/tipos-entrega.js';

/**
 * Entregas con repartidor (spec 009). Las escrituras llaman a las funciones SQL `tomar_pedido`, `recoger_subpedido`,
 * `entregar_pedido`, `liberar_pedido` y `desbloquear_entrega` (todo o nada, FOR UPDATE) y traducen sus excepciones
 * a `ErrorDominio`; las lecturas solo tocan tablas de orders.
 */
export interface EntregasRepository {
  tomar(pedidoId: string, repartidorId: string, ctx: ContextoPeticion): Promise<void>;
  recoger(
    subpedidoId: string,
    pedidoId: string,
    repartidorId: string,
    ctx: ContextoPeticion,
  ): Promise<void>;
  entregar(
    pedidoId: string,
    repartidorId: string,
    pin: string,
    ctx: ContextoPeticion,
  ): Promise<ResultadoEntrega>;
  liberar(pedidoId: string, adminId: string, ctx: ContextoPeticion): Promise<void>;
  desbloquear(pedidoId: string, adminId: string, ctx: ContextoPeticion): Promise<void>;

  /** Pedidos pagados sin repartidor y con algún subpedido por recoger, los más antiguos primero. */
  listarDisponibles(limite: number): Promise<DisponibleDetalle[]>;
  /** Pedidos del repartidor (los suyos), recientes primero. */
  listarDeRepartidor(repartidorId: string, limite: number): Promise<EntregaDetalle[]>;
  /** Pedido del repartidor; `null` si no existe o no es suyo. */
  buscarDeRepartidor(pedidoId: string, repartidorId: string): Promise<EntregaDetalle | null>;
  resumenDeRepartidor(repartidorId: string): Promise<ResumenEntregasRepartidor>;
  /** Máximo de pedidos activos por repartidor (configuración). */
  maximoActivos(): number;
  maximoIntentosPin(): number;

  resumenOperativo(desde: Date, hasta: Date): Promise<ResumenOperativo>;
}

export const ENTREGAS_REPOSITORY = Symbol('ENTREGAS_REPOSITORY');
