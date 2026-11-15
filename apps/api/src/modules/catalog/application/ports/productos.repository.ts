import type { EstadoProducto, ModoVenta } from '@mercado/shared';
import type { DbTx, Ejecutor } from '../../../../database/transaction.js';
import type { EdicionProducto } from '../../domain/producto.js';
import type { Producto } from '../../domain/tipos.js';

export interface FiltroProductos {
  estado?: EstadoProducto;
  categoriaId?: string;
  /** Búsqueda por nombre, sin distinguir mayúsculas (FR-009). */
  texto?: string;
}

export interface NuevoProducto {
  puestoId: string;
  categoriaId: string;
  nombre: string;
  descripcion: string | null;
  modoVenta: ModoVenta;
  presentacion: string;
  precioCentimos: number;
  stockMilesimas: number;
  usuarioId: string;
}

export interface ProductosRepository {
  /** Crea el producto ACTIVO. Lanza `NOMBRE_EN_USO` si el puesto ya tiene ese nombre y presentación (FR-007). */
  insertar(datos: NuevoProducto, tx: DbTx): Promise<Producto>;
  /** Productos del puesto por nombre y presentación (FR-009). */
  listarDePuesto(puestoId: string, filtro: FiltroProductos): Promise<Producto[]>;
  /** `WHERE id AND stall_id`: un producto de otro puesto es indistinguible de uno inexistente (FR-023). */
  buscarEnPuesto(id: string, puestoId: string, ejecutor?: Ejecutor): Promise<Producto | null>;
  /** Igual, con `SELECT … FOR UPDATE`: toda escritura sobre un producto empieza bloqueando su fila. */
  bloquearEnPuesto(id: string, puestoId: string, tx: DbTx): Promise<Producto | null>;
  /** Sustituye los campos editables que llegan. Lanza `NOMBRE_EN_USO`. */
  actualizar(id: string, campos: EdicionProducto, usuarioId: string, tx: DbTx): Promise<Producto>;
  cambiarEstado(id: string, estado: EstadoProducto, usuarioId: string, tx: DbTx): Promise<Producto>;
  fijarStock(id: string, milesimas: number, usuarioId: string, tx: DbTx): Promise<Producto>;
}

export const PRODUCTOS_REPOSITORY = Symbol('PRODUCTOS_REPOSITORY');
