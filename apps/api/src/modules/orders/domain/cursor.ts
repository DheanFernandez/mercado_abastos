import { z } from 'zod';

// Cursor opaco de las listas de pedidos y subpedidos: último par (marca, id) de la página anterior, en
// orden descendente. La marca es el `created_at` de PostgreSQL como texto con TODA su precisión
// (microsegundos): pasarlo por un Date de JavaScript (milisegundos) saltaría filas. Sin framework.

const MARCA = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;
const esquema = z.strictObject({ t: z.string().regex(MARCA), i: z.uuid() });

export interface CursorFecha {
  /** `created_at::text` tal como lo devuelve PostgreSQL. */
  marca: string;
  id: string;
}

export const codificarCursorFecha = (c: CursorFecha): string =>
  Buffer.from(JSON.stringify({ t: c.marca, i: c.id }), 'utf8').toString('base64url');

/** `null` si el texto no es un cursor válido. */
export function decodificarCursorFecha(texto: string): CursorFecha | null {
  try {
    const r = esquema.safeParse(JSON.parse(Buffer.from(texto, 'base64url').toString('utf8')));
    return r.success ? { marca: r.data.t, id: r.data.i } : null;
  } catch {
    return null;
  }
}
