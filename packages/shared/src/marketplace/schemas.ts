import { z } from 'zod';
import {
  LIMITE_PAGINA_DEFECTO,
  LIMITE_PAGINA_MAXIMO,
  MAX_BUSQUEDA,
  MAX_IDS_LOOKUP,
} from '../orders/enums.js';
import { SLUG_CATEGORIA_REGEX } from '../catalog/schemas.js';
import { longitud, objeto, texto } from '../zod-comun.js';

// Filtros públicos del marketplace y paginación por cursor (research R9).

const limite = z.coerce
  .number({ error: 'El límite debe ser un número.' })
  .int('El límite debe ser un número entero.')
  .min(1, 'El límite mínimo es 1.')
  .max(LIMITE_PAGINA_MAXIMO, `El límite máximo es ${LIMITE_PAGINA_MAXIMO}.`)
  .default(LIMITE_PAGINA_DEFECTO);

const cursor = texto('El cursor')
  .min(1, 'El cursor no es válido.')
  .max(300, 'El cursor no es válido.');

/** Órdenes del catálogo (spec 011). Sin `orden` se usa `nombre`, como antes. */
export const ORDENES_PRODUCTOS = ['recientes', 'precio_asc', 'precio_desc', 'nombre'] as const;
export type OrdenProductos = (typeof ORDENES_PRODUCTOS)[number];
export const ORDEN_PRODUCTOS_DEFECTO: OrdenProductos = 'nombre';

/** Paginación común de listados con cursor. */
export const paginaSchema = objeto({ after: cursor.optional(), limit: limite });

/** Filtros de `GET /marketplace/products` y de los productos de una tienda. */
export const filtrosProductosPublicosSchema = objeto({
  q: texto('La búsqueda')
    .trim()
    .refine(
      (valor) => longitud(valor) <= MAX_BUSQUEDA,
      `La búsqueda no puede tener más de ${MAX_BUSQUEDA} caracteres.`,
    )
    .optional(),
  categoryId: z.uuid({ error: 'La categoría no es un identificador válido.' }).optional(),
  /** Slug de la categoría (spec 011). */
  categoria: texto('La categoría')
    .max(60, 'La categoría no es válida.')
    .regex(SLUG_CATEGORIA_REGEX, 'La categoría no es válida.')
    .optional(),
  orden: z
    .enum(ORDENES_PRODUCTOS, { error: 'El orden no es válido.' })
    .default(ORDEN_PRODUCTOS_DEFECTO),
  after: cursor.optional(),
  limit: limite,
});

/** `GET /marketplace/products/lookup?ids=a,b,c`: de 1 a 50 UUID distintos. */
export const lookupProductosSchema = objeto({
  ids: texto('Los identificadores')
    .transform((valor) => [...new Set(valor.split(',').map((id) => id.trim()))])
    .pipe(
      z
        .array(z.uuid({ error: 'Uno de los identificadores no es válido.' }))
        .min(1, 'Indica al menos un producto.')
        .max(MAX_IDS_LOOKUP, `Se admiten hasta ${MAX_IDS_LOOKUP} productos.`),
    ),
});

export type PaginaInput = z.output<typeof paginaSchema>;
export type FiltrosProductosPublicosInput = z.output<typeof filtrosProductosPublicosSchema>;
export type LookupProductosInput = z.output<typeof lookupProductosSchema>;
