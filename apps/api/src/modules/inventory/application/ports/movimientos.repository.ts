import type { Movimiento } from '../../domain/movimiento.js';

/** Movimiento con su identidad, tal como lo guarda `stock_movements`. */
export interface MovimientoRegistrado extends Movimiento {
  id: number;
  productoId: string;
  subpedidoId: string | null;
  actorId: string | null;
  creadoEn: Date;
}

/** Lectura del registro de movimientos de stock (specs 005+006). La escritura es de las funciones SQL. */
export interface MovimientosRepository {
  listarDeSubpedido(subpedidoId: string): Promise<MovimientoRegistrado[]>;
  listarDeProducto(productoId: string, limite: number): Promise<MovimientoRegistrado[]>;
  /** Suma de cantidades por tipo de un producto, en milésimas (invariante SC-003). */
  totalesDeProducto(
    productoId: string,
  ): Promise<{ descuentoMilesimas: number; devolucionMilesimas: number }>;
}

export const MOVIMIENTOS_REPOSITORY = Symbol('MOVIMIENTOS_REPOSITORY');
