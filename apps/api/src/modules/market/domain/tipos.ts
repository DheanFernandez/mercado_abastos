import type { EstadoPuesto, Horario } from '@mercado/shared';

// Entidades del módulo market (data-model.md). Sin dependencias de NestJS, Drizzle ni Redis.

export interface Sector {
  id: string;
  nombre: string;
  descripcion: string | null;
  creadoEn: Date;
}

export interface Puesto {
  id: string;
  /** Normalizado en mayúsculas e inmutable (FR-004). */
  codigo: string;
  sectorId: string;
  /** Normalizado en mayúsculas; único dentro del sector (FR-003). */
  numero: string;
  estado: EstadoPuesto;
  comercianteId: string | null;
  creadoEn: Date;
  actualizadoEn: Date;
}

export interface Tienda {
  puestoId: string;
  nombre: string;
  descripcion: string | null;
  horario: Horario;
  /** Marcada como abierta por el comerciante (no es lo mismo que "cuenta como abierta", FR-022). */
  abierta: boolean;
  /** Ruta de la imagen en Storage; siempre null en la 002. */
  imagen: string | null;
  actualizadoEn: Date;
}

/** Por qué cambia el estado de un puesto (columna `cause` de `stall_status_log`). */
export type CausaCambioEstado = 'ADMIN' | 'DESASOCIACION';

/** Por qué se abre o se cierra una tienda (detalles de TIENDA_ABIERTA/TIENDA_CERRADA, research R10). */
export type CausaAperturaTienda =
  'COMERCIANTE' | 'PUESTO_INACTIVO' | 'PUESTO_SUSPENDIDO' | 'DESASOCIACION' | 'REASIGNACION';

export interface Asociacion {
  puestoId: string;
  comercianteId: string;
  inicio: Date;
  asignadoPor: string;
  motivoInicio: string | null;
  fin: Date | null;
  cerradoPor: string | null;
  motivoFin: string | null;
}

/** Una fila del plano digital: puesto con el nombre de su sector y lo necesario de su tienda. */
export interface FilaPlano {
  puesto: Puesto;
  sectorNombre: string;
  tienda: Pick<Tienda, 'nombre' | 'abierta'>;
}
