/**
 * Prepara el texto buscado para un `LIKE ... ESCAPE '\'` (research R9): recorta, junta espacios y escapa
 * `\`, `%` y `_` para que se traten como texto. La normalización de mayúsculas y tildes la hace PostgreSQL
 * (`normalizar_busqueda`) a ambos lados de la comparación. Devuelve `null` si no hay nada que buscar.
 */
export function prepararBusqueda(texto: string | undefined): string | null {
  const limpio = (texto ?? '').trim().replace(/\s+/g, ' ');
  if (limpio === '') return null;
  return limpio.replace(/[\\%_]/g, (c) => `\\${c}`);
}
