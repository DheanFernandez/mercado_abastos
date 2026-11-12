import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import { traducirViolacionUnica } from '../../../database/errores.js';
import type { DbTx } from '../../../database/transaction.js';
import type { AsociacionesRepository } from '../application/ports/asociaciones.repository.js';
import type { Asociacion } from '../domain/tipos.js';
import { esUuid } from './comun.js';
import { stallAssignments } from './schema.js';

type FilaAsociacion = typeof stallAssignments.$inferSelect;

const aAsociacion = (fila: FilaAsociacion): Asociacion => ({
  puestoId: fila.stallId,
  comercianteId: fila.merchantId,
  inicio: fila.startedAt,
  asignadoPor: fila.assignedBy,
  motivoInicio: fila.startReason,
  fin: fila.endedAt,
  cerradoPor: fila.endedBy,
  motivoFin: fila.endReason,
});

// Red de seguridad: el bloqueo de la fila del puesto ya impide dos asociaciones vigentes (research R5).
const YA_ASOCIADO = {
  stall_assignments_vigente_uidx: () =>
    new ErrorDominio('OPERACION_NO_PERMITIDA', 'El puesto ya tiene comerciante.', {
      regla: 'PUESTO_CON_COMERCIANTE',
    }),
};

@Injectable()
export class DrizzleAsociacionesRepository implements AsociacionesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async abrir(
    datos: { puestoId: string; comercianteId: string; asignadoPor: string; motivo: string | null },
    tx: DbTx,
  ): Promise<void> {
    try {
      await tx.insert(stallAssignments).values({
        stallId: datos.puestoId,
        merchantId: datos.comercianteId,
        assignedBy: datos.asignadoPor,
        startReason: datos.motivo,
      });
    } catch (error) {
      throw traducirViolacionUnica(error, YA_ASOCIADO);
    }
  }

  async cerrarVigente(
    puestoId: string,
    datos: { cerradoPor: string; motivo: string },
    tx: DbTx,
  ): Promise<void> {
    await tx
      .update(stallAssignments)
      .set({ endedAt: new Date(), endedBy: datos.cerradoPor, endReason: datos.motivo })
      .where(and(eq(stallAssignments.stallId, puestoId), isNull(stallAssignments.endedAt)));
  }

  async contarVigentesDeComerciante(comercianteId: string, tx: DbTx): Promise<number> {
    const [fila] = await tx
      .select({ total: count() })
      .from(stallAssignments)
      .where(and(eq(stallAssignments.merchantId, comercianteId), isNull(stallAssignments.endedAt)));
    return fila?.total ?? 0;
  }

  async historial(puestoId: string): Promise<Asociacion[]> {
    if (!esUuid(puestoId)) return [];
    const filas = await this.db
      .select()
      .from(stallAssignments)
      .where(eq(stallAssignments.stallId, puestoId))
      .orderBy(desc(stallAssignments.startedAt), desc(stallAssignments.id));
    return filas.map(aAsociacion);
  }
}
