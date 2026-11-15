import { MAX_IMAGENES_PRODUCTO } from '@mercado/shared';

// Reglas de las imágenes de un producto (FR-016 a FR-018). Sin dependencias de NestJS, Drizzle, Redis
// ni Storage. La validación del objeto subido está en common/storage/objeto-imagen.ts.

/** Posición (1 a 3) libre más baja, o `null` si el producto ya tiene el máximo (FR-017). */
export function posicionLibre(ocupadas: readonly number[]): number | null {
  for (let posicion = 1; posicion <= MAX_IMAGENES_PRODUCTO; posicion++) {
    if (!ocupadas.includes(posicion)) return posicion;
  }
  return null;
}

/** La primera imagen que se registra es la principal (FR-017). */
export const esPrimeraImagen = (cantidadActual: number): boolean => cantidadActual === 0;

/** Al quitar la principal pasa a serlo la de menor posición; sin imágenes restantes, ninguna. */
export function nuevaPrincipalTrasQuitar(
  restantes: readonly { id: string; posicion: number }[],
): string | null {
  const primera = [...restantes].sort((a, b) => a.posicion - b.posicion)[0];
  return primera?.id ?? null;
}
