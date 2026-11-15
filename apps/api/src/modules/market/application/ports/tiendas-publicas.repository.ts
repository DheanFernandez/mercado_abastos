/** Tienda pública: un puesto ACTIVO con comerciante ACTIVA (vista `v_puestos_publicos`, research R8). */
export interface TiendaPublicaFila {
  puestoId: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  imagen: string | null;
  sector: string;
}

export interface TiendasPublicasRepository {
  /** Tiendas visibles, ordenadas por nombre sin tildes ni mayúsculas (FR-001). */
  listar(): Promise<TiendaPublicaFila[]>;
  /** `null` si el puesto no es público (inactivo, suspendido, comerciante no ACTIVO) o no existe. */
  buscar(puestoId: string): Promise<TiendaPublicaFila | null>;
}

export const TIENDAS_PUBLICAS_REPOSITORY = Symbol('TIENDAS_PUBLICAS_REPOSITORY');
