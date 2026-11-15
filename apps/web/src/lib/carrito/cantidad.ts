import {
  KILO_MINIMO_MILESIMAS,
  KILO_PASO_MILESIMAS,
  MAX_CANTIDAD_LINEA_MILESIMAS,
  UNIDAD_MINIMA_MILESIMAS,
  cantidadAMilesimas,
  type ModoVenta,
} from '@mercado/shared';

/** Paso de los botones −/+: 0,25 kg por kilo, 1 por unidad (FR-008). */
export const pasoDe = (modo: ModoVenta): number =>
  modo === 'POR_KILO' ? KILO_PASO_MILESIMAS : UNIDAD_MINIMA_MILESIMAS;

/** Cantidad mínima comprable del modo. */
export const minimoDe = (modo: ModoVenta): number =>
  modo === 'POR_KILO' ? KILO_MINIMO_MILESIMAS : UNIDAD_MINIMA_MILESIMAS;

export const MAXIMO_MILESIMAS = MAX_CANTIDAD_LINEA_MILESIMAS;

/** 1250 → "1,25 kg" (mínimo 2 decimales); 3000 en unidades → "3 unidades". */
export function formatoCantidad(milesimas: number, modo: ModoVenta): string {
  if (modo === 'POR_KILO') {
    const texto = (milesimas / 1000).toFixed(3).replace(/(\d{2})0$/, '$1');
    return `${texto.replace('.', ',')} kg`;
  }
  const unidades = Math.round(milesimas / 1000);
  return `${unidades} ${unidades === 1 ? 'unidad' : 'unidades'}`;
}

/** Cantidad decimal del servidor ("1.250") con su unidad. */
export const formatoCantidadTexto = (cantidad: string, modo: ModoVenta): string =>
  formatoCantidad(cantidadAMilesimas(cantidad), modo);

/** 1250 → "1.250": el formato que espera la API en `quantity`. */
export const milesimasATexto = (milesimas: number): string => (milesimas / 1000).toFixed(3);

/** Identificador aleatorio para la `Idempotency-Key` (también en HTTP, donde no hay `randomUUID`). */
export function nuevaClave(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
