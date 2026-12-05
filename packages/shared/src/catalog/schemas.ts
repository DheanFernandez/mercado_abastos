import { z } from 'zod';
import { longitud, objeto, objetoEdicion, objetoEstricto, texto } from '../zod-comun.js';
import {
  ESTADOS_PRODUCTO,
  MAX_BYTES_IMAGEN,
  MODOS_VENTA,
  PRECIO_MAXIMO_CENTIMOS,
  STOCK_MAXIMO_MILESIMAS,
  TIPOS_IMAGEN,
} from './enums.js';

// Reglas de la spec 003 (FR-001 a FR-020) y data-model.md. Mensajes en español que nombran el campo.

const entre = (nombre: string, min: number, max: number) =>
  texto(nombre)
    .trim()
    .refine(
      (valor) => longitud(valor) >= min && longitud(valor) <= max,
      `${nombre} debe tener entre ${min} y ${max} caracteres.`,
    );

/** Texto opcional: `null`, ausente o solo espacios se guardan como `null`. */
const textoOpcional = (nombre: string, max: number) =>
  z
    .union([texto(nombre), z.null()], { error: `${nombre} debe ser un texto.` })
    .transform((valor) => (valor === null || valor.trim() === '' ? null : valor.trim()))
    .refine(
      (valor) => valor === null || longitud(valor) <= max,
      `${nombre} no puede tener más de ${max} caracteres.`,
    );

const uuid = (nombre: string) => z.uuid({ error: `${nombre} no es un identificador válido.` });

/** Cantidad como texto decimal con hasta 3 decimales (FR-011); el dominio la pasa a milésimas. */
export const cantidadSchema = z
  .string({ error: 'La cantidad debe ser un texto decimal, por ejemplo "8.500".' })
  .regex(
    /^\d{1,7}(\.\d{1,3})?$/,
    'La cantidad debe ser un número de 0 a 9999999.999 con hasta 3 decimales.',
  )
  .refine(
    (valor) => cantidadAMilesimas(valor) <= STOCK_MAXIMO_MILESIMAS,
    'La cantidad es demasiado grande.',
  );

/** "8.5" → 8500. Solo para textos que ya cumplen el formato de `cantidadSchema`. */
export function cantidadAMilesimas(valor: string): number {
  const [entera = '0', decimales = ''] = valor.split('.');
  return Number(entera) * 1000 + Number(decimales.padEnd(3, '0'));
}

/** 8500 → "8.500" (siempre con 3 decimales). */
export function milesimasACantidad(milesimas: number): string {
  const entera = Math.trunc(milesimas / 1000);
  const decimales = String(milesimas % 1000).padStart(3, '0');
  return `${entera}.${decimales}`;
}

// ---------- Categorías ----------

const nombreCategoria = entre('El nombre de la categoría', 2, 50);

export const categoriaSchema = objetoEstricto({ name: nombreCategoria });

/** Slug de categoría (spec 011): minúsculas, números y guiones; 2–60 caracteres. */
export const SLUG_CATEGORIA_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Imagen de categoría: ruta propia `/images/categorias/…` o URL https (≤ 300 caracteres). */
export const IMAGEN_CATEGORIA_REGEX = /^(\/images\/categorias\/[\w.-]+|https:\/\/\S+)$/;

const slugCategoria = z
  .string({ error: 'El slug debe ser un texto.' })
  .min(2, 'El slug debe tener entre 2 y 60 caracteres.')
  .max(60, 'El slug debe tener entre 2 y 60 caracteres.')
  .regex(SLUG_CATEGORIA_REGEX, 'El slug solo admite minúsculas, números y guiones.');
const imagenCategoria = z
  .string({ error: 'La imagen debe ser un texto.' })
  .max(300, 'La imagen no puede superar 300 caracteres.')
  .regex(
    IMAGEN_CATEGORIA_REGEX,
    'La imagen debe ser una ruta /images/categorias/… o una URL https.',
  );
const ordenCategoria = z
  .number({ error: 'El orden debe ser un número entero.' })
  .int('El orden debe ser un número entero.')
  .min(0, 'El orden mínimo es 0.')
  .max(9999, 'El orden máximo es 9999.');

export const edicionCategoriaSchema = objetoEdicion({
  name: nombreCategoria.optional(),
  slug: slugCategoria.optional(),
  imageUrl: imagenCategoria.nullable().optional(),
  order: ordenCategoria.optional(),
  isActive: z
    .boolean({ error: 'Indica si la categoría queda activa (true) o inactiva (false).' })
    .optional(),
});

// ---------- Productos ----------

const nombreProducto = entre('El nombre del producto', 2, 80);
const presentacion = entre('La presentación', 1, 30);
const descripcionProducto = textoOpcional('La descripción', 500);
const precio = z
  .number({ error: 'El precio debe ser un número entero de céntimos.' })
  .int('El precio debe ser un número entero de céntimos.')
  .min(1, 'El precio debe ser mayor que cero.')
  .max(PRECIO_MAXIMO_CENTIMOS, `El precio no puede superar ${PRECIO_MAXIMO_CENTIMOS} céntimos.`);

export const modoVentaSchema = z.enum(MODOS_VENTA, {
  error: 'El modo de venta debe ser POR_UNIDAD o POR_KILO.',
});
export const estadoProductoSchema = z.enum(ESTADOS_PRODUCTO, {
  error: 'El estado debe ser ACTIVO o INACTIVO.',
});

const productoBase = objetoEstricto({
  name: nombreProducto,
  description: descripcionProducto.optional(),
  categoryId: uuid('La categoría'),
  saleMode: modoVentaSchema,
  presentation: presentacion,
  priceCents: precio,
  stock: cantidadSchema,
});

const FORMATO_CANTIDAD = /^\d{1,7}(\.\d{1,3})?$/;

/**
 * FR-011: en un producto por unidad la cantidad es entera. Va en el esquema (depende solo del cuerpo)
 * para que este 400 preceda a la comprobación de propiedad (FR-024).
 */
export const productoSchema = productoBase.superRefine((producto, ctx) => {
  if (
    producto.saleMode === 'POR_UNIDAD' &&
    FORMATO_CANTIDAD.test(producto.stock) &&
    cantidadAMilesimas(producto.stock) % 1000 !== 0
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['stock'],
      message: 'En un producto por unidad la cantidad debe ser un número entero.',
    });
  }
});

/** El modo de venta y el stock no se editan aquí (FR-008, FR-012): se rechazan como desconocidos. */
export const edicionProductoSchema = objetoEdicion({
  name: nombreProducto.optional(),
  description: descripcionProducto.optional(),
  categoryId: uuid('La categoría').optional(),
  presentation: presentacion.optional(),
  priceCents: precio.optional(),
});

export const estadoProductoRequestSchema = objetoEstricto({ status: estadoProductoSchema });

export const ajusteStockSchema = objetoEstricto({
  stock: cantidadSchema,
  reason: entre('El motivo', 5, 200),
});

/** Filtros de GET /me/stalls/{id}/products (query string). */
export const filtroProductosSchema = objeto({
  status: estadoProductoSchema.optional(),
  categoryId: uuid('La categoría').optional(),
  q: texto('La búsqueda')
    .trim()
    .refine((valor) => longitud(valor) <= 80, 'La búsqueda no puede tener más de 80 caracteres.')
    .optional(),
});

// ---------- Imágenes ----------

export const permisoSubidaSchema = objetoEstricto({
  contentType: z.enum(TIPOS_IMAGEN, { error: 'La imagen debe ser JPG, PNG o WebP.' }),
  sizeBytes: z
    .number({ error: 'El tamaño debe ser un número de bytes.' })
    .int('El tamaño debe ser un número entero de bytes.')
    .min(1, 'El tamaño debe ser mayor que cero.')
    .max(MAX_BYTES_IMAGEN, 'La imagen no puede superar 2 MB.'),
});

export const confirmarImagenSchema = objetoEstricto({
  path: texto('La ruta')
    .min(1, 'La ruta es obligatoria.')
    .max(200, 'La ruta no puede tener más de 200 caracteres.'),
});

export type CategoriaInput = z.output<typeof categoriaSchema>;
export type EdicionCategoriaInput = z.output<typeof edicionCategoriaSchema>;
export type ProductoInput = z.output<typeof productoSchema>;
export type EdicionProductoInput = z.output<typeof edicionProductoSchema>;
export type EstadoProductoRequest = z.output<typeof estadoProductoRequestSchema>;
export type AjusteStockInput = z.output<typeof ajusteStockSchema>;
export type FiltroProductosInput = z.output<typeof filtroProductosSchema>;
export type PermisoSubidaInput = z.output<typeof permisoSubidaSchema>;
export type ConfirmarImagenInput = z.output<typeof confirmarImagenSchema>;
