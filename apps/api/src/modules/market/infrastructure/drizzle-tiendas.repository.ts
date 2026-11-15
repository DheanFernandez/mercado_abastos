import { Inject, Injectable } from '@nestjs/common';
import type { Horario } from '@mercado/shared';
import { and, eq } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { DbTx, Ejecutor } from '../../../database/transaction.js';
import type { TiendasRepository } from '../application/ports/tiendas.repository.js';
import type { Tienda } from '../domain/tipos.js';
import { esUuid } from './comun.js';
import { stores } from './schema.js';

type FilaTienda = typeof stores.$inferSelect;

const aTienda = (fila: FilaTienda): Tienda => ({
  puestoId: fila.stallId,
  nombre: fila.name,
  descripcion: fila.description,
  horario: fila.hours,
  abierta: fila.isOpen,
  imagen: fila.imagePath,
  actualizadoEn: fila.updatedAt,
});

@Injectable()
export class DrizzleTiendasRepository implements TiendasRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertarInicial(
    datos: { puestoId: string; nombre: string; horario: Horario },
    tx: DbTx,
  ): Promise<Tienda> {
    const [fila] = await tx
      .insert(stores)
      .values({ stallId: datos.puestoId, name: datos.nombre, hours: datos.horario })
      .returning();
    return aTienda(fila!);
  }

  async buscarPorPuesto(puestoId: string, ejecutor?: Ejecutor): Promise<Tienda | null> {
    if (!esUuid(puestoId)) return null;
    const [fila] = await (ejecutor ?? this.db)
      .select()
      .from(stores)
      .where(eq(stores.stallId, puestoId));
    return fila ? aTienda(fila) : null;
  }

  async cerrar(puestoId: string, tx: DbTx): Promise<boolean> {
    // Condicional: solo cambia (y se audita) si estaba abierta.
    const filas = await tx
      .update(stores)
      .set({ isOpen: false, updatedAt: new Date() })
      .where(and(eq(stores.stallId, puestoId), eq(stores.isOpen, true)))
      .returning({ id: stores.stallId });
    return filas.length > 0;
  }

  async marcarAbierta(
    puestoId: string,
    abierta: boolean,
    usuarioId: string,
    tx: DbTx,
  ): Promise<Tienda> {
    const [fila] = await tx
      .update(stores)
      .set({ isOpen: abierta, updatedAt: new Date(), updatedBy: usuarioId })
      .where(eq(stores.stallId, puestoId))
      .returning();
    return aTienda(fila!);
  }

  async fijarImagen(
    puestoId: string,
    ruta: string | null,
    usuarioId: string,
    tx: DbTx,
  ): Promise<Tienda> {
    const [fila] = await tx
      .update(stores)
      .set({ imagePath: ruta, updatedAt: new Date(), updatedBy: usuarioId })
      .where(eq(stores.stallId, puestoId))
      .returning();
    return aTienda(fila!);
  }

  async sustituir(
    puestoId: string,
    datos: Pick<Tienda, 'nombre' | 'descripcion' | 'horario'>,
    usuarioId: string,
    tx: DbTx,
  ): Promise<Tienda> {
    // Un único UPDATE con los tres campos (FR-023, research R5).
    const [fila] = await tx
      .update(stores)
      .set({
        name: datos.nombre,
        description: datos.descripcion,
        hours: datos.horario,
        updatedAt: new Date(),
        updatedBy: usuarioId,
      })
      .where(eq(stores.stallId, puestoId))
      .returning();
    return aTienda(fila!);
  }
}
