import type { DbTx, Ejecutor } from '../../../../database/transaction.js';
import type { Categoria } from '../../domain/tipos.js';

export interface CategoriasRepository {
  /** Crea la categoría activa. Lanza `NOMBRE_EN_USO` si el nombre ya existe (FR-001). */
  insertar(datos: { nombre: string }, tx: DbTx): Promise<Categoria>;
  /** Por nombre sin distinguir mayúsculas. Con `soloActivas`, las inactivas no se devuelven (FR-002). */
  listar(opciones: { soloActivas: boolean }): Promise<Categoria[]>;
  buscarPorId(id: string, ejecutor?: Ejecutor): Promise<Categoria | null>;
  /** `SELECT … FOR UPDATE`: serializa renombrados y cambios de estado de la misma categoría. */
  bloquearParaActualizar(id: string, tx: DbTx): Promise<Categoria | null>;
  /** Cambia nombre y/o estado. Lanza `NOMBRE_EN_USO`. */
  actualizar(
    id: string,
    campos: Partial<Pick<Categoria, 'nombre' | 'activa'>>,
    tx: DbTx,
  ): Promise<Categoria>;
}

export const CATEGORIAS_REPOSITORY = Symbol('CATEGORIAS_REPOSITORY');
