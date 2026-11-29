import { z } from 'zod';
import { ESTADOS_PAGO } from '../orders/enums.js';
import { ESTADOS_REEMBOLSO, TIPOS_REEMBOLSO } from './enums.js';

// Respuestas de specs/008-pago-mercadopago/contracts/openapi.yaml. Fechas en texto ISO 8601, dinero en céntimos.

export const reembolsoSchema = z.object({
  id: z.uuid(),
  tipo: z.enum(TIPOS_REEMBOLSO),
  subpedidoId: z.uuid().nullable(),
  montoCents: z.number().int().positive(),
  estado: z.enum(ESTADOS_REEMBOLSO),
  creadoEn: z.string(),
});

export const reembolsoAdminSchema = reembolsoSchema.extend({
  pedidoId: z.uuid(),
  intentos: z.number().int().min(0),
  codigoError: z.string().nullable(),
});

export const iniciarPagoRespuestaSchema = z.object({
  urlPago: z.url(),
  expiraEn: z.string(),
  reutilizada: z.boolean(),
});

export const verificarPagoRespuestaSchema = z.object({
  estadoPago: z.enum(ESTADOS_PAGO),
  pagado: z.boolean(),
  pagoEnProceso: z.boolean(),
});

export const pagoPedidoSchema = z.object({
  pedidoId: z.uuid(),
  estadoPago: z.enum(ESTADOS_PAGO),
  totalCents: z.number().int(),
  shippingCents: z.number().int(),
  expiraEn: z.string().nullable(),
  reembolsos: z.array(reembolsoSchema),
});
