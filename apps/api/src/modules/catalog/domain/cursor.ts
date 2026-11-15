import { z } from 'zod';

// Cursor opaco de la paginación del marketplace (research R9): codifica el último par (search_name, id)
// de la página anterior. Sin dependencias de framework.

const esquema = z.strictObject({ n: z.string().max(200), i: z.uuid() });

export interface CursorProductos {
  /** `search_name` del último producto de la página. */
  nombre: string;
  id: string;
}

export const codificarCursor = (cursor: CursorProductos): string =>
  Buffer.from(JSON.stringify({ n: cursor.nombre, i: cursor.id }), 'utf8').toString('base64url');

/** Devuelve `null` si el texto no es un cursor válido (manipulado, truncado o de otra forma). */
export function decodificarCursor(texto: string): CursorProductos | null {
  try {
    const dato: unknown = JSON.parse(Buffer.from(texto, 'base64url').toString('utf8'));
    const r = esquema.safeParse(dato);
    return r.success ? { nombre: r.data.n, id: r.data.i } : null;
  } catch {
    return null;
  }
}
