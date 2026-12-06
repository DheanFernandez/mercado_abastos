import type { DbTx, Ejecutor } from '../../../../database/transaction.js';
import type { Categoria } from '../../domain/tipos.js';

export interface CategoriasRepository {
  /**
   * Crea la categoría activa con su slug (único; se reintenta con sufijo si choca) y orden al final.
   * Lanza `NOMBRE_EN_USO` si el nombre ya existe (FR-001).
   */
  insertar(datos: { nombre: string; slug: string }, tx: DbTx): Promise<Categoria>;
  /** Por `orden`, nombre e id (spec 011). Con `soloActivas`, las inactivas no se devuelven (FR-002). */
  listar(opciones: { soloActivas: boolean }): Promise<Categoria[]>;
  buscarPorId(id: string, ejecutor?: Ejecutor): Promise<Categoria | null>;
  /** `SELECT … FOR UPDATE`: serializa renombrados y cambios de estado de la misma categoría. */
  bloquearParaActualizar(id: string, tx: DbTx): Promise<Categoria | null>;
  /** Cambia nombre, estado, slug, imagen y/o orden. Lanza `NOMBRE_EN_USO` (nombre o slug repetidos). */
  actualizar(
    id: string,
    campos: Partial<Pick<Categoria, 'nombre' | 'activa' | 'slug' | 'imagenUrl' | 'orden'>>,
    tx: DbTx,
  ): Promise<Categoria>;
}

export const CATEGORIAS_REPOSITORY = Symbol('CATEGORIAS_REPOSITORY');
