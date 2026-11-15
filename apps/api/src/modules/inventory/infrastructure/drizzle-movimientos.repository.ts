import { Inject, Injectable } from '@nestjs/common';
import { cantidadAMilesimas } from '@mercado/shared';
import { desc, eq, sql } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type {
  MovimientoRegistrado,
  MovimientosRepository,
} from '../application/ports/movimientos.repository.js';
import type { TipoMovimiento } from '../domain/movimiento.js';
import { stockMovements } from './schema.js';

type Fila = typeof stockMovements.$inferSelect;

const aMovimiento = (f: Fila): MovimientoRegistrado => ({
  id: f.id,
  productoId: f.productId,
  tipo: f.type as TipoMovimiento,
  cantidadMilesimas: cantidadAMilesimas(f.quantity),
  antesMilesimas: cantidadAMilesimas(f.stockBefore),
  despuesMilesimas: cantidadAMilesimas(f.stockAfter),
  motivo: f.reason,
  subpedidoId: f.subOrderId,
  actorId: f.actorId,
  creadoEn: f.createdAt,
});

@Injectable()
export class DrizzleMovimientosRepository implements MovimientosRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listarDeSubpedido(subpedidoId: string): Promise<MovimientoRegistrado[]> {
    const filas = await this.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.subOrderId, subpedidoId))
      .orderBy(stockMovements.id);
    return filas.map(aMovimiento);
  }

  async listarDeProducto(productoId: string, limite: number): Promise<MovimientoRegistrado[]> {
    const filas = await this.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.productId, productoId))
      .orderBy(desc(stockMovements.id))
      .limit(limite);
    return filas.map(aMovimiento);
  }

  async totalesDeProducto(productoId: string) {
    const filas = await this.db
      .select({
        tipo: stockMovements.type,
        total: sql<string>`coalesce(sum(${stockMovements.quantity}), 0)::text`,
      })
      .from(stockMovements)
      .where(eq(stockMovements.productId, productoId))
      .groupBy(stockMovements.type);
    const de = (tipo: TipoMovimiento) =>
      cantidadAMilesimas(filas.find((f) => f.tipo === tipo)?.total ?? '0');
    return { descuentoMilesimas: de('DESCUENTO'), devolucionMilesimas: de('DEVOLUCION') };
  }
}
