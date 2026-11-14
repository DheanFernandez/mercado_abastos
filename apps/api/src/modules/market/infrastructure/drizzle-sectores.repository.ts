import { Inject, Injectable } from '@nestjs/common';
import { asc, count, eq, sql } from 'drizzle-orm';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import { traducirViolacionUnica } from '../../../database/errores.js';
import type { DbTx, Ejecutor } from '../../../database/transaction.js';
import type {
  SectorConConteo,
  SectoresRepository,
} from '../application/ports/sectores.repository.js';
import type { Sector } from '../domain/tipos.js';
import { esUuid } from './comun.js';
import { sectors, stalls } from './schema.js';

type FilaSector = typeof sectors.$inferSelect;

const aSector = (fila: FilaSector): Sector => ({
  id: fila.id,
  nombre: fila.name,
  descripcion: fila.description,
  creadoEn: fila.createdAt,
});

const NOMBRE_EN_USO = {
  sectors_name_uidx: () => new ErrorDominio('NOMBRE_EN_USO', 'Ya existe un sector con ese nombre.'),
};

@Injectable()
export class DrizzleSectoresRepository implements SectoresRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertar(datos: { nombre: string; descripcion: string | null }, tx: DbTx): Promise<Sector> {
    try {
      const [fila] = await tx
        .insert(sectors)
        .values({ name: datos.nombre, description: datos.descripcion })
        .returning();
      return aSector(fila!);
    } catch (error) {
      throw traducirViolacionUnica(error, NOMBRE_EN_USO);
    }
  }

  async listar(): Promise<SectorConConteo[]> {
    const filas = await this.db
      .select({ sector: sectors, puestos: count(stalls.id) })
      .from(sectors)
      .leftJoin(stalls, eq(stalls.sectorId, sectors.id))
      .groupBy(sectors.id)
      .orderBy(asc(sql`lower(${sectors.name})`), asc(sectors.id));
    return filas.map((f) => ({ ...aSector(f.sector), puestos: f.puestos }));
  }

  async buscarPorId(id: string, ejecutor?: Ejecutor): Promise<Sector | null> {
    if (!esUuid(id)) return null;
    const [fila] = await (ejecutor ?? this.db).select().from(sectors).where(eq(sectors.id, id));
    return fila ? aSector(fila) : null;
  }

  async bloquearParaActualizar(id: string, tx: DbTx): Promise<Sector | null> {
    if (!esUuid(id)) return null;
    const [fila] = await tx.select().from(sectors).where(eq(sectors.id, id)).for('update');
    return fila ? aSector(fila) : null;
  }

  async actualizar(
    id: string,
    campos: Partial<Pick<Sector, 'nombre' | 'descripcion'>>,
    tx: DbTx,
  ): Promise<Sector> {
    try {
      const [fila] = await tx
        .update(sectors)
        .set({
          ...(campos.nombre !== undefined && { name: campos.nombre }),
          ...(campos.descripcion !== undefined && { description: campos.descripcion }),
          updatedAt: new Date(),
        })
        .where(eq(sectors.id, id))
        .returning();
      return aSector(fila!);
    } catch (error) {
      throw traducirViolacionUnica(error, NOMBRE_EN_USO);
    }
  }

  async tienePuestos(id: string, tx: DbTx): Promise<boolean> {
    const [fila] = await tx
      .select({ id: stalls.id })
      .from(stalls)
      .where(eq(stalls.sectorId, id))
      .limit(1);
    return fila !== undefined;
  }

  async eliminar(id: string, tx: DbTx): Promise<void> {
    await tx.delete(sectors).where(eq(sectors.id, id));
  }
}
