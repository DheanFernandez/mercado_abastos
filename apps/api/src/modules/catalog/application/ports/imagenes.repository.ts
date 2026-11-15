import type { Ejecutor } from '../../../../database/transaction.js';
import type { ImagenProducto } from '../../domain/tipos.js';

export interface ImagenesRepository {
  /** Imágenes de varios productos en una sola consulta, por producto y posición (sin N+1, SC-007). */
  listarDeProductos(productoIds: string[], ejecutor?: Ejecutor): Promise<ImagenProducto[]>;
}

export const IMAGENES_REPOSITORY = Symbol('IMAGENES_REPOSITORY');
