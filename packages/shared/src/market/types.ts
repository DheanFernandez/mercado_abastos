import type { EstadoCuenta } from '../auth/enums.js';
import type { EstadoPuesto, MotivoCerrada } from './enums.js';
import type { Horario } from './schemas.js';

// Tipos de respuesta de specs/002-mercado-puestos/contracts/openapi.yaml. Fechas en texto ISO 8601.

export interface Sector {
  id: string;
  name: string;
  description: string | null;
  stallCount: number;
}

export interface Comerciante {
  id: string;
  name: string;
  email: string;
  status: EstadoCuenta;
}

export interface Tienda {
  name: string;
  description: string | null;
  hours: Horario;
  /** Marcada como abierta por el comerciante. */
  isOpen: boolean;
  /** FR-022: marcada abierta, puesto ACTIVO y cuenta del comerciante activa. */
  isOpenEffective: boolean;
  closedReason: MotivoCerrada | null;
  /** Siempre null en la 002 (la subida es de la 003). */
  imageUrl: string | null;
  updatedAt: string;
}

export interface PuestoResumen {
  id: string;
  code: string;
  sectorId: string;
  sectorName: string;
  number: string;
  status: EstadoPuesto;
  storeName: string;
  isOpenEffective: boolean;
  closedReason: MotivoCerrada | null;
}

export interface PuestoPlano extends PuestoResumen {
  merchant: Comerciante | null;
}

export interface SectorConPuestos {
  id: string;
  name: string;
  stalls: PuestoPlano[];
}

export interface PuestoDetalle extends PuestoPlano {
  store: Tienda;
}

export interface PuestoPropio extends PuestoResumen {
  store: Tienda;
  canEditStore: boolean;
  canOpenStore: boolean;
}

export interface Asociacion {
  merchant: Comerciante;
  startedAt: string;
  assignedBy: string;
  startReason: string | null;
  endedAt: string | null;
  endedBy: string | null;
  endReason: string | null;
}
