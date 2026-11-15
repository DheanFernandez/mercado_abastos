import {
  STOCK_MAXIMO_MILESIMAS,
  cantidadAMilesimas,
  milesimasACantidad,
  type ModoVenta,
} from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type { Producto } from './tipos.js';

// Reglas del producto (FR-004 a FR-011). Sin dependencias de NestJS, Drizzle, Redis ni Storage. Las
// cantidades se manejan en milésimas enteras: nunca se suman ni se comparan como flotantes.

/** "8.5" → 8500. El texto ya cumple el formato de `cantidadSchema` (validado en el borde HTTP). */
export const aMilesimas = (cantidad: string): number => cantidadAMilesimas(cantidad);

/** 8500 → "8.500". */
export const aCantidad = (milesimas: number): string => milesimasACantidad(milesimas);

/** Espacios repetidos o extremos → uno solo; tildes y "ñ" se conservan. */
export const normalizarEspacios = (texto: string): string => texto.trim().replace(/\s+/g, ' ');

const invalido = (mensaje: string) =>
  new ErrorDominio('VALIDACION', 'Revisa los datos ingresados.', {
    campos: [{ campo: 'stock', mensaje }],
  });

/**
 * FR-011: el stock es un entero de milésimas entre 0 y 9 999 999 999 (9 999 999,999) y, en un producto
 * por unidad, un número entero de unidades. Lanza `VALIDACION` sobre el campo `stock`.
 */
export function validarStockPorModo(modo: ModoVenta, milesimas: number): void {
  if (!Number.isInteger(milesimas) || milesimas < 0) {
    throw invalido('La cantidad no puede ser negativa ni tener más de 3 decimales.');
  }
  if (milesimas > STOCK_MAXIMO_MILESIMAS) throw invalido('La cantidad es demasiado grande.');
  if (modo === 'POR_UNIDAD' && milesimas % 1000 !== 0) {
    throw invalido('En un producto por unidad la cantidad debe ser un número entero.');
  }
}

type Valor = string | number | null;
export type CambiosProducto = Partial<
  Record<
    'name' | 'description' | 'categoryId' | 'presentation' | 'priceCents',
    { antes: Valor; despues: Valor }
  >
>;

/** Campos editables que llegan (ya normalizados); los ausentes no cambian. */
export interface EdicionProducto {
  nombre?: string;
  descripcion?: string | null;
  categoriaId?: string;
  presentacion?: string;
  precioCentimos?: number;
}

/** Solo lo que cambia de verdad, con el formato de `details.cambios` de PRODUCTO_ACTUALIZADO. */
export function diferenciaProducto(actual: Producto, nuevo: EdicionProducto): CambiosProducto {
  const cambios: CambiosProducto = {};
  if (nuevo.nombre !== undefined && nuevo.nombre !== actual.nombre) {
    cambios.name = { antes: actual.nombre, despues: nuevo.nombre };
  }
  if (nuevo.descripcion !== undefined && nuevo.descripcion !== actual.descripcion) {
    cambios.description = { antes: actual.descripcion, despues: nuevo.descripcion };
  }
  if (nuevo.categoriaId !== undefined && nuevo.categoriaId !== actual.categoriaId) {
    cambios.categoryId = { antes: actual.categoriaId, despues: nuevo.categoriaId };
  }
  if (nuevo.presentacion !== undefined && nuevo.presentacion !== actual.presentacion) {
    cambios.presentation = { antes: actual.presentacion, despues: nuevo.presentacion };
  }
  if (nuevo.precioCentimos !== undefined && nuevo.precioCentimos !== actual.precioCentimos) {
    cambios.priceCents = { antes: actual.precioCentimos, despues: nuevo.precioCentimos };
  }
  return cambios;
}
