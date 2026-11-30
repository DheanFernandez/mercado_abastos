import { z } from 'zod';
import { objetoEstricto } from '../zod-comun.js';
import { LONGITUD_PIN } from './enums.js';

/** Cuerpo de `POST /me/deliveries/{orderId}/deliver`: el PIN de 4 dígitos que muestra el cliente. */
export const entregarSchema = objetoEstricto({
  pin: z
    .string({ error: `El PIN debe tener ${LONGITUD_PIN} dígitos.` })
    .regex(new RegExp(`^[0-9]{${LONGITUD_PIN}}$`), `El PIN debe tener ${LONGITUD_PIN} dígitos.`),
});
export type EntregarInput = z.output<typeof entregarSchema>;

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe ser AAAA-MM-DD.');

/** Filtro de fechas del resumen del admin (días inclusivos, hora de Lima). */
export const filtroResumenSchema = z.object({
  from: fecha.optional(),
  to: fecha.optional(),
});
export type FiltroResumenInput = z.output<typeof filtroResumenSchema>;
