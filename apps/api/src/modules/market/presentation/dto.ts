import type {
  Asociacion,
  Comerciante,
  PuestoDetalle,
  PuestoPlano,
  PuestoPropio,
  PuestoResumen,
  Sector,
  SectorConPuestos,
  Tienda,
} from '@mercado/shared';
import type { ResumenUsuario } from '../../auth/application/directorio-usuarios.service.js';
import type { EntradaHistorial } from '../application/asociacion/asociacion.use-cases.js';
import type { VistaPuestoPropio } from '../application/mis-puestos/mis-puestos.use-cases.js';
import type { SectorConConteo } from '../application/ports/sectores.repository.js';
import type {
  SectorDelPlano,
  VistaPuestoDetalle,
} from '../application/puestos/puestos.use-cases.js';
import type { VistaPuesto } from '../application/vistas.js';
import type { Tienda as TiendaDominio } from '../domain/tipos.js';

// Conversión de las vistas de la aplicación a los DTOs de contracts/openapi.yaml de la 002.

export const aSectorDto = (sector: SectorConConteo): Sector => ({
  id: sector.id,
  name: sector.nombre,
  description: sector.descripcion,
  stallCount: sector.puestos,
});

const aComercianteDto = (resumen: ResumenUsuario | null): Comerciante | null =>
  resumen && {
    id: resumen.id,
    name: resumen.nombre,
    email: resumen.email,
    status: resumen.estado,
  };

export function aPuestoPlanoDto(vista: VistaPuesto): PuestoPlano {
  return {
    id: vista.puesto.id,
    code: vista.puesto.codigo,
    sectorId: vista.puesto.sectorId,
    sectorName: vista.sectorNombre,
    number: vista.puesto.numero,
    status: vista.puesto.estado,
    storeName: vista.tienda.nombre,
    isOpenEffective: vista.apertura.abiertaEfectiva,
    closedReason: vista.apertura.motivoCerrada,
    merchant: aComercianteDto(vista.comerciante),
  };
}

export function aTiendaDto(tienda: TiendaDominio, vista: Pick<VistaPuesto, 'apertura'>): Tienda {
  return {
    name: tienda.nombre,
    description: tienda.descripcion,
    hours: tienda.horario,
    isOpen: tienda.abierta,
    isOpenEffective: vista.apertura.abiertaEfectiva,
    closedReason: vista.apertura.motivoCerrada,
    // La subida de imágenes es de la spec 003: hasta entonces no hay URL pública que dar.
    imageUrl: null,
    updatedAt: tienda.actualizadoEn.toISOString(),
  };
}

export const aPuestoDetalleDto = (vista: VistaPuestoDetalle): PuestoDetalle => ({
  ...aPuestoPlanoDto(vista),
  store: aTiendaDto(vista.tienda, vista),
});

export const aPlanoDto = (plano: SectorDelPlano[]): SectorConPuestos[] =>
  plano.map((s) => ({
    id: s.sector.id,
    name: s.sector.nombre,
    stalls: s.puestos.map(aPuestoPlanoDto),
  }));

export function aAsociacionDto(entrada: EntradaHistorial): Asociacion {
  // La FK con ON DELETE RESTRICT garantiza que el comerciante existe (research R3).
  const merchant = aComercianteDto(entrada.comerciante);
  if (!merchant) {
    throw new Error(`Asociación sin comerciante ${entrada.asociacion.comercianteId}`);
  }
  return {
    merchant,
    startedAt: entrada.asociacion.inicio.toISOString(),
    assignedBy: entrada.asociacion.asignadoPor,
    startReason: entrada.asociacion.motivoInicio,
    endedAt: entrada.asociacion.fin?.toISOString() ?? null,
    endedBy: entrada.asociacion.cerradoPor,
    endReason: entrada.asociacion.motivoFin,
  };
}

/** Puesto visto por su comerciante: sin datos de la cuenta del comerciante (FR-025). */
export function aPuestoResumenDto(vista: VistaPuesto): PuestoResumen {
  const { merchant: _omitido, ...resumen } = aPuestoPlanoDto(vista);
  return resumen;
}

export const aPuestoPropioDto = (vista: VistaPuestoPropio): PuestoPropio => ({
  ...aPuestoResumenDto(vista),
  store: aTiendaDto(vista.tienda, vista),
  canEditStore: vista.puedeEditar,
  canOpenStore: vista.puedeAbrir,
});
