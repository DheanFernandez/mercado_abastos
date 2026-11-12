import { DIAS_SEMANA, type Horario } from '@mercado/shared';

// Normalización de datos del mercado (FR-003, FR-018, research R7 y R9). Los esquemas de
// @mercado/shared ya normalizan la entrada HTTP; estas funciones lo garantizan también en el dominio.

export const normalizarCodigo = (codigo: string): string => codigo.trim().toUpperCase();

export const normalizarNumero = (numero: string): string => numero.trim().toUpperCase();

export function normalizarTexto(texto: string | null | undefined): string | null {
  const recortado = texto?.trim() ?? '';
  return recortado === '' ? null : recortado;
}

export const nombreTiendaInicial = (codigo: string): string => `Puesto ${codigo}`;

export function horarioInicial(): Horario {
  return DIAS_SEMANA.map((day) => ({ day, closed: true as const }));
}
