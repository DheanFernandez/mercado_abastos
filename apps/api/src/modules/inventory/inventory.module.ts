import { Module } from '@nestjs/common';
import { MovimientosService } from './application/movimientos.service.js';
import { MOVIMIENTOS_REPOSITORY } from './application/ports/movimientos.repository.js';
import { DrizzleMovimientosRepository } from './infrastructure/drizzle-movimientos.repository.js';

/**
 * Inventario (specs 005+006): dueño de `stock_movements` y de las funciones SQL de descuento y
 * devolución (research R1). En TypeScript expone solo la consulta de movimientos.
 */
@Module({
  providers: [
    { provide: MOVIMIENTOS_REPOSITORY, useClass: DrizzleMovimientosRepository },
    MovimientosService,
  ],
  exports: [MovimientosService],
})
export class InventoryModule {}
