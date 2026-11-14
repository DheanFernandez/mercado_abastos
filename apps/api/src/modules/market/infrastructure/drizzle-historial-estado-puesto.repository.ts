import { Injectable } from '@nestjs/common';
import type { DbTx } from '../../../database/transaction.js';
import type {
  CambioEstadoPuesto,
  HistorialEstadoPuestoRepository,
} from '../application/ports/historial-estado-puesto.repository.js';
import { stallStatusLog } from './schema.js';

@Injectable()
export class DrizzleHistorialEstadoPuestoRepository implements HistorialEstadoPuestoRepository {
  async registrar(cambio: CambioEstadoPuesto, tx: DbTx): Promise<void> {
    await tx.insert(stallStatusLog).values({
      stallId: cambio.puestoId,
      fromStatus: cambio.de,
      toStatus: cambio.a,
      reason: cambio.motivo,
      cause: cambio.causa,
      adminId: cambio.adminId,
    });
  }
}
