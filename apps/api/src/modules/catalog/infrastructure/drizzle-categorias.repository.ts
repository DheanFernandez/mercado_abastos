import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { DATABASE, type Database } from '../../../database/database.module.js';
import { traducirViolacionUnica } from '../../../database/errores.js';
import type { DbTx, Ejecutor } from '../../../database/transaction.js';
import type { CategoriasRepository } from '../application/ports/categorias.repository.js';
import { esUuid } from '../domain/identificador.js';
import type { Categoria } from '../domain/tipos.js';
import { categories } from './schema.js';

type FilaCategoria = typeof categories.$inferSelect;

export const aCategoria = (fila: FilaCategoria): Categoria => ({
  id: fila.id,
  nombre: fila.name,
  activa: fila.isActive,
  creadoEn: fila.createdAt,
  actualizadoEn: fila.updatedAt,
});

const NOMBRE_EN_USO = {
  categories_name_uidx: () =>
    new ErrorDominio('NOMBRE_EN_USO', 'Ya existe una categoría con ese nombre.'),
};

@Injectable()
export class DrizzleCategoriasRepository implements CategoriasRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertar(datos: { nombre: string }, tx: DbTx): Promise<Categoria> {
    try {
      const [fila] = await tx.insert(categories).values({ name: datos.nombre }).returning();
      return aCategoria(fila!);
    } catch (error) {
      throw traducirViolacionUnica(error, NOMBRE_EN_USO);
    }
  }

  async listar(opciones: { soloActivas: boolean }): Promise<Categoria[]> {
    const consulta = this.db.select().from(categories);
    const filas = await (
      opciones.soloActivas ? consulta.where(eq(categories.isActive, true)) : consulta
    ).orderBy(asc(sql`lower(${categories.name})`), asc(categories.id));
    return filas.map(aCategoria);
  }

  async buscarPorId(id: string, ejecutor?: Ejecutor): Promise<Categoria | null> {
    if (!esUuid(id)) return null;
    const [fila] = await (ejecutor ?? this.db)
      .select()
      .from(categories)
      .where(eq(categories.id, id));
    return fila ? aCategoria(fila) : null;
  }

  async bloquearParaActualizar(id: string, tx: DbTx): Promise<Categoria | null> {
    if (!esUuid(id)) return null;
    const [fila] = await tx.select().from(categories).where(eq(categories.id, id)).for('update');
    return fila ? aCategoria(fila) : null;
  }

  async actualizar(
    id: string,
    campos: Partial<Pick<Categoria, 'nombre' | 'activa'>>,
    tx: DbTx,
  ): Promise<Categoria> {
    try {
      const [fila] = await tx
        .update(categories)
        .set({
          ...(campos.nombre !== undefined && { name: campos.nombre }),
          ...(campos.activa !== undefined && { isActive: campos.activa }),
          updatedAt: new Date(),
        })
        .where(eq(categories.id, id))
        .returning();
      return aCategoria(fila!);
    } catch (error) {
      throw traducirViolacionUnica(error, NOMBRE_EN_USO);
    }
  }
}
