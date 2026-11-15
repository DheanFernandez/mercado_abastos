import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { DbTx, Ejecutor } from '../../../database/transaction.js';
import type { ImagenesRepository } from '../application/ports/imagenes.repository.js';
import { esUuid } from '../domain/identificador.js';
import type { ImagenProducto } from '../domain/tipos.js';
import { productImages } from './schema.js';

type FilaImagen = typeof productImages.$inferSelect;

export const aImagen = (fila: FilaImagen): ImagenProducto => ({
  id: fila.id,
  productoId: fila.productId,
  ruta: fila.path,
  posicion: fila.position,
  principal: fila.isPrimary,
  creadoEn: fila.createdAt,
});

@Injectable()
export class DrizzleImagenesRepository implements ImagenesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listarDeProductos(productoIds: string[], ejecutor?: Ejecutor): Promise<ImagenProducto[]> {
    const ids = productoIds.filter(esUuid);
    if (ids.length === 0) return [];
    const filas = await (ejecutor ?? this.db)
      .select()
      .from(productImages)
      .where(inArray(productImages.productId, ids))
      .orderBy(asc(productImages.productId), asc(productImages.position));
    return filas.map(aImagen);
  }

  async buscarPorRuta(ruta: string, ejecutor?: Ejecutor): Promise<ImagenProducto | null> {
    const [fila] = await (ejecutor ?? this.db)
      .select()
      .from(productImages)
      .where(eq(productImages.path, ruta));
    return fila ? aImagen(fila) : null;
  }

  async buscarEnProducto(
    imagenId: string,
    productoId: string,
    ejecutor?: Ejecutor,
  ): Promise<ImagenProducto | null> {
    if (!esUuid(imagenId) || !esUuid(productoId)) return null;
    const [fila] = await (ejecutor ?? this.db)
      .select()
      .from(productImages)
      .where(and(eq(productImages.id, imagenId), eq(productImages.productId, productoId)));
    return fila ? aImagen(fila) : null;
  }

  async insertar(
    datos: { productoId: string; ruta: string; posicion: number; principal: boolean },
    tx: DbTx,
  ): Promise<ImagenProducto> {
    const [fila] = await tx
      .insert(productImages)
      .values({
        productId: datos.productoId,
        path: datos.ruta,
        position: datos.posicion,
        isPrimary: datos.principal,
      })
      .returning();
    return aImagen(fila!);
  }

  async marcarPrincipal(productoId: string, imagenId: string, tx: DbTx): Promise<void> {
    // El índice único parcial admite una sola principal: se quita la anterior antes de fijar la nueva.
    await tx
      .update(productImages)
      .set({ isPrimary: false })
      .where(and(eq(productImages.productId, productoId), eq(productImages.isPrimary, true)));
    await tx.update(productImages).set({ isPrimary: true }).where(eq(productImages.id, imagenId));
  }

  async eliminar(imagenId: string, tx: DbTx): Promise<void> {
    await tx.delete(productImages).where(eq(productImages.id, imagenId));
  }
}
