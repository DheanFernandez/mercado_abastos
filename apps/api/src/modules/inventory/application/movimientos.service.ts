import { Inject, Injectable } from '@nestjs/common';
import {
  MOVIMIENTOS_REPOSITORY,
  type MovimientoRegistrado,
  type MovimientosRepository,
} from './ports/movimientos.repository.js';

/**
 * Servicio público del módulo `inventory` (principio II): consulta de los movimientos de stock. El
 * descuento y la devolución ocurren dentro de las funciones SQL `crear_pedido` y
 * `cambiar_estado_subpedido` para ser atómicos (research R1); la 008+009 usará este servicio.
 */
@Injectable()
export class MovimientosService {
  constructor(@Inject(MOVIMIENTOS_REPOSITORY) private readonly repo: MovimientosRepository) {}

  deSubpedido(subpedidoId: string): Promise<MovimientoRegistrado[]> {
    return this.repo.listarDeSubpedido(subpedidoId);
  }

  deProducto(productoId: string, limite = 50): Promise<MovimientoRegistrado[]> {
    return this.repo.listarDeProducto(productoId, Math.min(Math.max(limite, 1), 200));
  }

  totales(productoId: string) {
    return this.repo.totalesDeProducto(productoId);
  }
}
