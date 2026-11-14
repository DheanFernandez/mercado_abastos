import type { DbTx, Ejecutor } from '../../../../database/transaction.js';
import type { Sector } from '../../domain/tipos.js';

export interface SectorConConteo extends Sector {
  puestos: number;
}

export interface SectoresRepository {
  /** Lanza `NOMBRE_EN_USO` si el nombre ya existe sin distinguir mayúsculas (FR-001). */
  insertar(datos: { nombre: string; descripcion: string | null }, tx: DbTx): Promise<Sector>;
  /** Ordenados por nombre, con su número de puestos. */
  listar(): Promise<SectorConConteo[]>;
  buscarPorId(id: string, ejecutor?: Ejecutor): Promise<Sector | null>;
  /** `SELECT … FOR UPDATE`: serializa la edición y el borrado del mismo sector. */
  bloquearParaActualizar(id: string, tx: DbTx): Promise<Sector | null>;
  /** Lanza `NOMBRE_EN_USO` si el nombre nuevo ya existe. */
  actualizar(
    id: string,
    campos: Partial<Pick<Sector, 'nombre' | 'descripcion'>>,
    tx: DbTx,
  ): Promise<Sector>;
  tienePuestos(id: string, tx: DbTx): Promise<boolean>;
  eliminar(id: string, tx: DbTx): Promise<void>;
}

export const SECTORES_REPOSITORY = Symbol('SECTORES_REPOSITORY');
