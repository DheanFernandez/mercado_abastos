import type { DbTx, Ejecutor } from '../../../../database/transaction.js';
import type { ImagenProducto } from '../../domain/tipos.js';

export interface ImagenesRepository {
  /** Imágenes de varios productos en una sola consulta, por producto y posición (sin N+1, SC-007). */
  listarDeProductos(productoIds: string[], ejecutor?: Ejecutor): Promise<ImagenProducto[]>;
  /** Imagen por su ruta (única en toda la tabla), para que confirmar dos veces no duplique. */
  buscarPorRuta(ruta: string, ejecutor?: Ejecutor): Promise<ImagenProducto | null>;
  /** Imagen de ese producto; una de otro producto es indistinguible de una inexistente. */
  buscarEnProducto(
    imagenId: string,
    productoId: string,
    ejecutor?: Ejecutor,
  ): Promise<ImagenProducto | null>;
  insertar(
    datos: { productoId: string; ruta: string; posicion: number; principal: boolean },
    tx: DbTx,
  ): Promise<ImagenProducto>;
  /** Deja `imagenId` como única principal del producto (primero quita la anterior). */
  marcarPrincipal(productoId: string, imagenId: string, tx: DbTx): Promise<void>;
  eliminar(imagenId: string, tx: DbTx): Promise<void>;
}

export const IMAGENES_REPOSITORY = Symbol('IMAGENES_REPOSITORY');
