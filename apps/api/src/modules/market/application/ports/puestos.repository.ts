import type { EstadoPuesto } from '@mercado/shared';
import type { DbTx, Ejecutor } from '../../../../database/transaction.js';
import type { FilaPlano, Puesto } from '../../domain/tipos.js';

export interface FiltroPlano {
  sectorId?: string;
  estado?: EstadoPuesto;
}

export interface PuestosRepository {
  /** Crea el puesto INACTIVO sin comerciante. Lanza `CODIGO_EN_USO` o `NUMERO_EN_USO` (FR-003). */
  insertar(datos: { codigo: string; sectorId: string; numero: string }, tx: DbTx): Promise<Puesto>;
  buscarPorId(id: string, ejecutor?: Ejecutor): Promise<Puesto | null>;
  /**
   * `SELECT … FOR UPDATE` (research R5): toda operación que cambia el estado, el comerciante o la
   * tienda de un puesto empieza bloqueando su fila.
   */
  bloquearParaActualizar(id: string, tx: DbTx): Promise<Puesto | null>;
  /** Mueve de sector o cambia el número; nunca el código (FR-004). Lanza `NUMERO_EN_USO`. */
  actualizarUbicacion(
    id: string,
    campos: Partial<Pick<Puesto, 'sectorId' | 'numero'>>,
    tx: DbTx,
  ): Promise<Puesto>;
  cambiarEstado(id: string, estado: EstadoPuesto, tx: DbTx): Promise<Puesto>;
  /** Cambia el comerciante vigente (`null` lo quita). La asociación se registra aparte. */
  cambiarComerciante(id: string, comercianteId: string | null, tx: DbTx): Promise<Puesto>;
  /** Plano digital: sectores por nombre y, dentro de cada uno, puestos por número (FR-009). */
  listarPlano(filtro: FiltroPlano): Promise<FilaPlano[]>;
  /** Puestos del comerciante en este momento, en el orden del plano (FR-025). */
  listarDeComerciante(comercianteId: string): Promise<FilaPlano[]>;
  /**
   * RB-01: el puesto solo si pertenece a `comercianteId` (`WHERE id = … AND merchant_id = …`, con
   * `FOR UPDATE` si `paraActualizar`). Lo usa únicamente `AccesoPuestos` (research R4).
   */
  buscarPropio(
    id: string,
    comercianteId: string,
    opciones: { ejecutor?: Ejecutor; paraActualizar?: boolean },
  ): Promise<Puesto | null>;
}

export const PUESTOS_REPOSITORY = Symbol('PUESTOS_REPOSITORY');
