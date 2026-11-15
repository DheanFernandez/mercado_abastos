import type { Horario } from '@mercado/shared';
import type { DbTx, Ejecutor } from '../../../../database/transaction.js';
import type { Tienda } from '../../domain/tipos.js';

export interface TiendasRepository {
  /** Tienda inicial del puesto, en la misma transacción que el puesto (FR-018). */
  insertarInicial(
    datos: { puestoId: string; nombre: string; horario: Horario },
    tx: DbTx,
  ): Promise<Tienda>;
  buscarPorPuesto(puestoId: string, ejecutor?: Ejecutor): Promise<Tienda | null>;
  /** Marca la tienda como cerrada; `true` si estaba abierta (para auditar solo un cambio real). */
  cerrar(puestoId: string, tx: DbTx): Promise<boolean>;
  /** Marca la tienda como abierta o cerrada por el comerciante. */
  marcarAbierta(puestoId: string, abierta: boolean, usuarioId: string, tx: DbTx): Promise<Tienda>;
  /** Fija o quita (`null`) la ruta de la imagen de la tienda (spec 003, FR-019). */
  fijarImagen(puestoId: string, ruta: string | null, usuarioId: string, tx: DbTx): Promise<Tienda>;
  /** Sustituye nombre, descripción y horario en un único `UPDATE` (FR-023, research R5). */
  sustituir(
    puestoId: string,
    datos: Pick<Tienda, 'nombre' | 'descripcion' | 'horario'>,
    usuarioId: string,
    tx: DbTx,
  ): Promise<Tienda>;
}

export const TIENDAS_REPOSITORY = Symbol('TIENDAS_REPOSITORY');
