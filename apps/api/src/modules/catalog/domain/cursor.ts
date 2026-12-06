import { z } from 'zod';

// Cursor opaco de la paginación del marketplace (research R9, spec 011 D-04): codifica el último par
// (valor de orden, id) de la página anterior. Todos los órdenes terminan en `id`, así que el recorrido no repite ni
// salta productos aunque haya precios o fechas iguales. Sin dependencias de framework.

export const ORDENES_CURSOR = ['recientes', 'precio_asc', 'precio_desc', 'nombre'] as const;
export type OrdenCursor = (typeof ORDENES_CURSOR)[number];

const esquema = z.strictObject({
  o: z.enum(ORDENES_CURSOR),
  v: z.string().min(1).max(200),
  i: z.uuid(),
});
// Forma anterior a la spec 011: solo existía el orden por nombre.
const esquemaAntiguo = z.strictObject({ n: z.string().max(200), i: z.uuid() });

const FORMATO_VALOR: Record<OrdenCursor, RegExp> = {
  nombre: /^[\s\S]{0,200}$/,
  precio_asc: /^\d{1,9}$/,
  precio_desc: /^\d{1,9}$/,
  // `created_at::text` de PostgreSQL con microsegundos y zona: "2026-12-04 22:12:00.123456+00".
  recientes: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/,
};

export interface CursorProductos {
  orden: OrdenCursor;
  /** `search_name`, precio en céntimos o `created_at` (texto de PostgreSQL), según `orden`. */
  valor: string;
  id: string;
}

export const codificarCursor = (cursor: CursorProductos): string =>
  Buffer.from(JSON.stringify({ o: cursor.orden, v: cursor.valor, i: cursor.id }), 'utf8').toString(
    'base64url',
  );

/**
 * Devuelve `null` si el texto no es un cursor válido para ese `orden`: manipulado, truncado, de otra forma o
 * generado con otro orden. El cursor antiguo `{ n, i }` solo vale con `orden = nombre`.
 */
export function decodificarCursor(texto: string, orden: OrdenCursor): CursorProductos | null {
  try {
    const dato: unknown = JSON.parse(Buffer.from(texto, 'base64url').toString('utf8'));
    const nuevo = esquema.safeParse(dato);
    if (nuevo.success) {
      const { o, v, i } = nuevo.data;
      return o === orden && FORMATO_VALOR[o].test(v) ? { orden: o, valor: v, id: i } : null;
    }
    const antiguo = esquemaAntiguo.safeParse(dato);
    return antiguo.success && orden === 'nombre'
      ? { orden: 'nombre', valor: antiguo.data.n, id: antiguo.data.i }
      : null;
  } catch {
    return null;
  }
}
