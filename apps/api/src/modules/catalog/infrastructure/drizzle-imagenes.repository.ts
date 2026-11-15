import { Inject, Injectable } from '@nestjs/common';
import { asc, inArray } from 'drizzle-orm';
import { DATABASE, type Database } from '../../../database/database.module.js';
import type { Ejecutor } from '../../../database/transaction.js';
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
}
