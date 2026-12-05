import { z } from 'zod';
import { cantidadAMilesimas } from '../catalog/schemas.js';
import type { ModoVenta } from '../catalog/enums.js';
import { paginaSchema } from '../marketplace/schemas.js';
import { longitud, objeto, objetoEstricto, texto } from '../zod-comun.js';
import {
  ESTADOS_SUBPEDIDO,
  DIRECCION_MAX,
  DIRECCION_MIN,
  KILO_MINIMO_MILESIMAS,
  KILO_PASO_MILESIMAS,
  MAX_CANTIDAD_LINEA_MILESIMAS,
  MAX_LINEAS_PEDIDO,
  UNIDAD_MINIMA_MILESIMAS,
} from './enums.js';

// Reglas de cantidad y de pedido de las specs 005+006 (FR-008, FR-010, FR-027). La API las vuelve a
// validar y `crear_pedido` las repite en SQL (defensa en profundidad, research R3).

const FORMATO = /^\d{1,7}([.,]\d{1,3})?$/;

/**
 * Mensaje de error si `milesimas` no es una cantidad comprable del modo, o `null` si es válida.
 * POR_UNIDAD: entero ≥ 1. POR_KILO: ≥ 0,25 y múltiplo de 0,25. Máximo 100 por línea.
 */
export function errorDeCantidad(modo: ModoVenta, milesimas: number): string | null {
  if (!Number.isInteger(milesimas) || milesimas <= 0) return 'La cantidad debe ser mayor que cero.';
  if (milesimas > MAX_CANTIDAD_LINEA_MILESIMAS) return 'La cantidad no puede superar 100.';
  if (modo === 'POR_UNIDAD') {
    return milesimas % UNIDAD_MINIMA_MILESIMAS === 0
      ? null
      : 'En un producto por unidad la cantidad debe ser un número entero de 1 en adelante.';
  }
  if (milesimas < KILO_MINIMO_MILESIMAS || milesimas % KILO_PASO_MILESIMAS !== 0) {
    return 'En un producto por kilo la cantidad mínima es 0,25 kg y sube de 0,25 en 0,25.';
  }
  return null;
}

/** Texto decimal ("1.250" o "1,25") → "1.250" normalizado con punto, o error. */
const textoCantidad = z
  .string({ error: 'La cantidad debe ser un texto decimal, por ejemplo "1.250".' })
  .trim()
  .regex(FORMATO, 'La cantidad debe ser un número con hasta 3 decimales.')
  .transform((valor) => valor.replace(',', '.'));

/** Cantidad de una línea según el modo de venta (la usa la web; el borde HTTP no conoce el modo). */
export const cantidadPedidoSchema = (modo: ModoVenta) =>
  textoCantidad.superRefine((valor, ctx) => {
    const mensaje = errorDeCantidad(modo, cantidadAMilesimas(valor));
    if (mensaje) ctx.addIssue({ code: 'custom', message: mensaje });
  });

const lineaPedido = objeto({
  productId: z.uuid({ error: 'El producto no es un identificador válido.' }),
  quantity: textoCantidad.refine(
    (valor) => cantidadAMilesimas(valor) > 0,
    'La cantidad debe ser mayor que cero.',
  ),
});

/**
 * Cuerpo de `POST /orders`. Los objetos NO son estrictos a propósito: un precio (`priceCents`,
 * `unitPrice`, `total`) que llegue se descarta sin error y el servidor usa el vigente (FR-010, SC-004).
 * La cantidad por modo de venta la valida `crear_pedido` (el cuerpo no conoce el modo).
 */
export const crearPedidoSchema = objeto({
  items: z
    .array(lineaPedido, { error: 'Indica los productos del pedido.' })
    .min(1, 'El pedido necesita al menos un producto.')
    .max(MAX_LINEAS_PEDIDO, `Un pedido admite hasta ${MAX_LINEAS_PEDIDO} productos distintos.`),
  // Spec 009: a dónde lleva el repartidor el pedido. Obligatoria al confirmar.
  address: texto('La dirección y referencia')
    .trim()
    .refine(
      (valor) => longitud(valor) >= DIRECCION_MIN && longitud(valor) <= DIRECCION_MAX,
      `La dirección y referencia debe tener entre ${DIRECCION_MIN} y ${DIRECCION_MAX} caracteres.`,
    ),
});

/** Cuerpo de `POST /orders/cotizar` (spec 011): los ítems de `crearPedidoSchema`, sin dirección. No reserva stock. */
export const cotizarInputSchema = objeto({
  items: z
    .array(lineaPedido, { error: 'Indica los productos del pedido.' })
    .min(1, 'El pedido necesita al menos un producto.')
    .max(MAX_LINEAS_PEDIDO, `Un pedido admite hasta ${MAX_LINEAS_PEDIDO} productos distintos.`),
});

/** Búsqueda del admin por código de pedido (spec 011): "AYM-AB12CD", "ab12cd" o un prefijo de 3 a 12 caracteres. */
export const codigoBusquedaSchema = texto('El código')
  .trim()
  .min(3, 'Escribe al menos 3 caracteres del código.')
  .max(12, 'El código es demasiado largo.');

/** Filtros de `GET /orders` (admin): paginación + búsqueda por código de pedido (spec 011). */
export const filtroPedidosAdminSchema = paginaSchema.extend({
  code: codigoBusquedaSchema.optional(),
});

export const rechazoSchema = objetoEstricto({
  reason: texto('El motivo')
    .trim()
    .refine(
      (valor) => [...valor].length >= 5 && [...valor].length <= 200,
      'El motivo debe tener entre 5 y 200 caracteres.',
    ),
});

/** Filtros de `GET /me/sub-orders` (bandeja del comerciante): estado, puesto y cursor. */
export const filtroBandejaSchema = paginaSchema.extend({
  status: z.enum(ESTADOS_SUBPEDIDO, { error: 'El estado no es válido.' }).optional(),
  stallId: z.uuid({ error: 'El puesto no es un identificador válido.' }).optional(),
});

export type FiltroBandejaInput = z.output<typeof filtroBandejaSchema>;
export type CrearPedidoInput = z.output<typeof crearPedidoSchema>;
export type CotizarInput = z.output<typeof cotizarInputSchema>;
export type FiltroPedidosAdminInput = z.output<typeof filtroPedidosAdminSchema>;
export type RechazoInput = z.output<typeof rechazoSchema>;
