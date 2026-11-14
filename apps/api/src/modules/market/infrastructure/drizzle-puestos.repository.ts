import { Inject, Injectable } from '@nestjs/common';
import type { EstadoPuesto } from '@mercado/shared';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import { traducirViolacionUnica } from '../../../database/errores.js';
import type { DbTx, Ejecutor } from '../../../database/transaction.js';
import type { FiltroPlano, PuestosRepository } from '../application/ports/puestos.repository.js';
import type { FilaPlano, Puesto } from '../domain/tipos.js';
import { esUuid } from './comun.js';
import { sectors, stalls, stores } from './schema.js';

type FilaPuesto = typeof stalls.$inferSelect;

const aPuesto = (fila: FilaPuesto): Puesto => ({
  id: fila.id,
  codigo: fila.code,
  sectorId: fila.sectorId,
  numero: fila.number,
  // El CHECK stalls_status_valido garantiza que es uno de los tres estados.
  estado: fila.status as EstadoPuesto,
  comercianteId: fila.merchantId,
  creadoEn: fila.createdAt,
  actualizadoEn: fila.updatedAt,
});

const EN_USO = {
  stalls_code_uidx: () => new ErrorDominio('CODIGO_EN_USO', 'Ya existe un puesto con ese código.'),
  stalls_sector_number_uidx: () =>
    new ErrorDominio('NUMERO_EN_USO', 'Ya hay un puesto con ese número en el sector.'),
};

@Injectable()
export class DrizzlePuestosRepository implements PuestosRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertar(
    datos: { codigo: string; sectorId: string; numero: string },
    tx: DbTx,
  ): Promise<Puesto> {
    try {
      const [fila] = await tx
        .insert(stalls)
        .values({ code: datos.codigo, sectorId: datos.sectorId, number: datos.numero })
        .returning();
      return aPuesto(fila!);
    } catch (error) {
      throw traducirViolacionUnica(error, EN_USO);
    }
  }

  async buscarPorId(id: string, ejecutor?: Ejecutor): Promise<Puesto | null> {
    if (!esUuid(id)) return null;
    const [fila] = await (ejecutor ?? this.db).select().from(stalls).where(eq(stalls.id, id));
    return fila ? aPuesto(fila) : null;
  }

  async bloquearParaActualizar(id: string, tx: DbTx): Promise<Puesto | null> {
    if (!esUuid(id)) return null;
    const [fila] = await tx.select().from(stalls).where(eq(stalls.id, id)).for('update');
    return fila ? aPuesto(fila) : null;
  }

  async actualizarUbicacion(
    id: string,
    campos: Partial<Pick<Puesto, 'sectorId' | 'numero'>>,
    tx: DbTx,
  ): Promise<Puesto> {
    try {
      const [fila] = await tx
        .update(stalls)
        .set({
          ...(campos.sectorId !== undefined && { sectorId: campos.sectorId }),
          ...(campos.numero !== undefined && { number: campos.numero }),
          updatedAt: new Date(),
        })
        .where(eq(stalls.id, id))
        .returning();
      return aPuesto(fila!);
    } catch (error) {
      throw traducirViolacionUnica(error, EN_USO);
    }
  }

  async cambiarEstado(id: string, estado: EstadoPuesto, tx: DbTx): Promise<Puesto> {
    const [fila] = await tx
      .update(stalls)
      .set({ status: estado, updatedAt: new Date() })
      .where(eq(stalls.id, id))
      .returning();
    return aPuesto(fila!);
  }

  async cambiarComerciante(id: string, comercianteId: string | null, tx: DbTx): Promise<Puesto> {
    const [fila] = await tx
      .update(stalls)
      .set({ merchantId: comercianteId, updatedAt: new Date() })
      .where(eq(stalls.id, id))
      .returning();
    return aPuesto(fila!);
  }

  async listarPlano(filtro: FiltroPlano): Promise<FilaPlano[]> {
    const condiciones: SQL[] = [];
    if (filtro.sectorId) condiciones.push(eq(stalls.sectorId, filtro.sectorId));
    if (filtro.estado) condiciones.push(eq(stalls.status, filtro.estado));
    return this.consultarPlano(condiciones.length > 0 ? and(...condiciones) : undefined);
  }

  async listarDeComerciante(comercianteId: string): Promise<FilaPlano[]> {
    if (!esUuid(comercianteId)) return [];
    return this.consultarPlano(eq(stalls.merchantId, comercianteId));
  }

  async buscarPropio(
    id: string,
    comercianteId: string,
    opciones: { ejecutor?: Ejecutor; paraActualizar?: boolean },
  ): Promise<Puesto | null> {
    if (!esUuid(id) || !esUuid(comercianteId)) return null;
    const consulta = (opciones.ejecutor ?? this.db)
      .select()
      .from(stalls)
      .where(and(eq(stalls.id, id), eq(stalls.merchantId, comercianteId)));
    const [fila] = await (opciones.paraActualizar ? consulta.for('update') : consulta);
    return fila ? aPuesto(fila) : null;
  }

  /** Una sola consulta `stalls ⋈ sectors ⋈ stores`, en el orden del plano (FR-009, SC-008). */
  private async consultarPlano(donde: SQL | undefined): Promise<FilaPlano[]> {
    const filas = await this.db
      .select({
        puesto: stalls,
        sectorNombre: sectors.name,
        tiendaNombre: stores.name,
        tiendaAbierta: stores.isOpen,
      })
      .from(stalls)
      .innerJoin(sectors, eq(sectors.id, stalls.sectorId))
      .innerJoin(stores, eq(stores.stallId, stalls.id))
      .where(donde)
      .orderBy(
        asc(sql`lower(${sectors.name})`),
        asc(sectors.id),
        // Orden natural de números como "2" y "12": primero por longitud y después por texto.
        asc(sql`char_length(${stalls.number})`),
        asc(stalls.number),
      );
    return filas.map((f) => ({
      puesto: aPuesto(f.puesto),
      sectorNombre: f.sectorNombre,
      tienda: { nombre: f.tiendaNombre, abierta: f.tiendaAbierta },
    }));
  }
}
