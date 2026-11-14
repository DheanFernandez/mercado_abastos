import type {
  AperturaTiendaInput,
  Asociacion,
  AsignacionInput,
  CambioEstadoPuestoInput,
  EdicionPuestoInput,
  EdicionSectorInput,
  EstadoPuesto,
  PuestoDetalle,
  PuestoInput,
  PuestoPropio,
  PuestoResumen,
  Sector,
  SectorConPuestos,
  SectorInput,
  Tienda,
  TiendaInput,
} from '@mercado/shared';
import { api } from '@/lib/auth/api-client';

// Operaciones de specs/002-mercado-puestos/contracts/openapi.yaml. La API vuelve a validar y a comprobar
// permisos en cada una; aquí solo se tipan.

const id = (valor: string) => encodeURIComponent(valor);

// Sectores (admin)
export const listarSectores = () => api<Sector[]>('/sectors');
export const crearSector = (datos: SectorInput) =>
  api<Sector>('/sectors', { metodo: 'POST', cuerpo: datos });
export const editarSector = (sectorId: string, datos: EdicionSectorInput) =>
  api<Sector>(`/sectors/${id(sectorId)}`, { metodo: 'PATCH', cuerpo: datos });
export const eliminarSector = (sectorId: string) =>
  api(`/sectors/${id(sectorId)}`, { metodo: 'DELETE' });

// Puestos (admin)
export function verPlano(filtros: { sectorId?: string; status?: EstadoPuesto } = {}) {
  const consulta = new URLSearchParams();
  if (filtros.sectorId) consulta.set('sectorId', filtros.sectorId);
  if (filtros.status) consulta.set('status', filtros.status);
  const texto = consulta.toString();
  return api<SectorConPuestos[]>(`/stalls${texto ? `?${texto}` : ''}`);
}
export const crearPuesto = (datos: PuestoInput) =>
  api<PuestoDetalle>('/stalls', { metodo: 'POST', cuerpo: datos });
export const verPuesto = (puestoId: string) => api<PuestoDetalle>(`/stalls/${id(puestoId)}`);
export const editarPuesto = (puestoId: string, datos: EdicionPuestoInput) =>
  api<PuestoDetalle>(`/stalls/${id(puestoId)}`, { metodo: 'PATCH', cuerpo: datos });
export const cambiarEstadoPuesto = (puestoId: string, datos: CambioEstadoPuestoInput) =>
  api<PuestoDetalle>(`/stalls/${id(puestoId)}/status`, { metodo: 'PUT', cuerpo: datos });
export const asignarComerciante = (puestoId: string, datos: AsignacionInput) =>
  api<PuestoDetalle>(`/stalls/${id(puestoId)}/merchant`, { metodo: 'PUT', cuerpo: datos });
export const historialAsociaciones = (puestoId: string) =>
  api<Asociacion[]>(`/stalls/${id(puestoId)}/assignments`);

// Mis puestos (comerciante)
export const misPuestos = () => api<PuestoResumen[]>('/me/stalls');
export const miPuesto = (puestoId: string) => api<PuestoPropio>(`/me/stalls/${id(puestoId)}`);
export const editarMiTienda = (puestoId: string, datos: TiendaInput) =>
  api<Tienda>(`/me/stalls/${id(puestoId)}/store`, { metodo: 'PUT', cuerpo: datos });
export const abrirCerrarMiTienda = (puestoId: string, datos: AperturaTiendaInput) =>
  api<Tienda>(`/me/stalls/${id(puestoId)}/store/open`, { metodo: 'PUT', cuerpo: datos });
