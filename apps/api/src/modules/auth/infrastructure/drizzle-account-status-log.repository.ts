import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { DbTx } from '../../../database/transaction.js';
import type {
  HistorialEstadoRepository,
  NuevaEntradaHistorial,
} from '../application/ports/historial-estado.repository.js';
import type { EntradaHistorialEstado } from '../domain/historial-estado.js';
import { accountStatusLog } from './schema.js';

@Injectable()
export class DrizzleAccountStatusLogRepository implements HistorialEstadoRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listarPorUsuario(usuarioId: string): Promise<EntradaHistorialEstado[]> {
    const filas = await this.db
      .select()
      .from(accountStatusLog)
      .where(eq(accountStatusLog.userId, usuarioId))
      .orderBy(asc(accountStatusLog.createdAt), asc(accountStatusLog.id));
    return filas.map((fila) => ({
      accion: fila.action,
      motivo: fila.reason,
      adminId: fila.adminId,
      fecha: fila.createdAt,
    }));
  }

  async registrar(entrada: NuevaEntradaHistorial, tx: DbTx): Promise<void> {
    await tx.insert(accountStatusLog).values({
      userId: entrada.usuarioId,
      action: entrada.accion,
      reason: entrada.motivo,
      adminId: entrada.adminId,
    });
  }
}
