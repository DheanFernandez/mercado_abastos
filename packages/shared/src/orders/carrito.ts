import type { ModoVenta } from '../catalog/enums.js';
import { errorDeCantidad } from './schemas.js';
import { calcularSubtotalCentimos } from './subtotal.js';

// Lógica pura del carrito (FR-007, FR-008). Vive en shared para probarla sin navegador: la web solo
// añade el almacenamiento en localStorage. El carrito nunca es autoridad: el servidor recalcula todo.

export const VERSION_CARRITO = 1;

export interface LineaCarrito {
  productId: string;
  stallId: string;
  stallCode: string;
  stallName: string;
  nombre: string;
  modoVenta: ModoVenta;
  presentacion: string;
  /** Solo de referencia para mostrar; al confirmar manda el precio vigente del servidor. */
  precioCentimos: number;
  cantidadMilesimas: number;
  imagenUrl: string | null;
}

export interface Carrito {
  version: typeof VERSION_CARRITO;
  lineas: LineaCarrito[];
}

export type ResultadoCarrito = { ok: true; carrito: Carrito } | { ok: false; error: string };

export const carritoVacio = (): Carrito => ({ version: VERSION_CARRITO, lineas: [] });

/** Agrega la línea; si el producto ya está, suma las cantidades. Valida la cantidad resultante. */
export function agregarAlCarrito(carrito: Carrito, linea: LineaCarrito): ResultadoCarrito {
  const existente = carrito.lineas.find((l) => l.productId === linea.productId);
  const cantidad = (existente?.cantidadMilesimas ?? 0) + linea.cantidadMilesimas;
  const error = errorDeCantidad(linea.modoVenta, cantidad);
  if (error) return { ok: false, error };
  const nueva = { ...linea, cantidadMilesimas: cantidad };
  const lineas = existente
    ? carrito.lineas.map((l) => (l.productId === linea.productId ? nueva : l))
    : [...carrito.lineas, nueva];
  return { ok: true, carrito: { ...carrito, lineas } };
}

export function cambiarCantidad(
  carrito: Carrito,
  productId: string,
  cantidadMilesimas: number,
): ResultadoCarrito {
  const linea = carrito.lineas.find((l) => l.productId === productId);
  if (!linea) return { ok: false, error: 'El producto no está en el carrito.' };
  const error = errorDeCantidad(linea.modoVenta, cantidadMilesimas);
  if (error) return { ok: false, error };
  return {
    ok: true,
    carrito: {
      ...carrito,
      lineas: carrito.lineas.map((l) =>
        l.productId === productId ? { ...l, cantidadMilesimas } : l,
      ),
    },
  };
}

export const quitarDelCarrito = (carrito: Carrito, productId: string): Carrito => ({
  ...carrito,
  lineas: carrito.lineas.filter((l) => l.productId !== productId),
});

export const subtotalLinea = (linea: LineaCarrito): number =>
  calcularSubtotalCentimos(linea.precioCentimos, linea.cantidadMilesimas);

export interface GrupoPuesto {
  stallId: string;
  stallCode: string;
  stallName: string;
  lineas: LineaCarrito[];
  subtotalCentimos: number;
}

/** Líneas agrupadas por puesto, en el orden en que apareció cada puesto. */
export function agruparPorPuesto(carrito: Carrito): GrupoPuesto[] {
  const grupos = new Map<string, GrupoPuesto>();
  for (const linea of carrito.lineas) {
    const grupo = grupos.get(linea.stallId) ?? {
      stallId: linea.stallId,
      stallCode: linea.stallCode,
      stallName: linea.stallName,
      lineas: [],
      subtotalCentimos: 0,
    };
    grupo.lineas.push(linea);
    grupo.subtotalCentimos += subtotalLinea(linea);
    grupos.set(linea.stallId, grupo);
  }
  return [...grupos.values()];
}

export const totalCarrito = (carrito: Carrito): number =>
  carrito.lineas.reduce((suma, linea) => suma + subtotalLinea(linea), 0);

export const serializarCarrito = (carrito: Carrito): string => JSON.stringify(carrito);

const esLinea = (valor: unknown): valor is LineaCarrito => {
  if (typeof valor !== 'object' || valor === null) return false;
  const l = valor as Record<string, unknown>;
  return (
    typeof l.productId === 'string' &&
    typeof l.stallId === 'string' &&
    typeof l.stallCode === 'string' &&
    typeof l.stallName === 'string' &&
    typeof l.nombre === 'string' &&
    (l.modoVenta === 'POR_UNIDAD' || l.modoVenta === 'POR_KILO') &&
    typeof l.presentacion === 'string' &&
    Number.isInteger(l.precioCentimos) &&
    Number.isInteger(l.cantidadMilesimas) &&
    errorDeCantidad(l.modoVenta, l.cantidadMilesimas as number) === null &&
    (l.imagenUrl === null || typeof l.imagenUrl === 'string')
  );
};

/** Lee un carrito guardado; JSON corrupto, de otra versión o con líneas inválidas → carrito vacío. */
export function leerCarrito(guardado: string | null): Carrito {
  if (!guardado) return carritoVacio();
  try {
    const dato: unknown = JSON.parse(guardado);
    if (typeof dato !== 'object' || dato === null) return carritoVacio();
    const { version, lineas } = dato as { version?: unknown; lineas?: unknown };
    if (version !== VERSION_CARRITO || !Array.isArray(lineas)) return carritoVacio();
    if (!lineas.every(esLinea)) return carritoVacio();
    if (new Set(lineas.map((l) => l.productId)).size !== lineas.length) return carritoVacio();
    return { version: VERSION_CARRITO, lineas };
  } catch {
    return carritoVacio();
  }
}
