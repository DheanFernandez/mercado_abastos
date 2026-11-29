import type { z } from 'zod';
import type {
  iniciarPagoRespuestaSchema,
  pagoPedidoSchema,
  reembolsoAdminSchema,
  reembolsoSchema,
  verificarPagoRespuestaSchema,
} from './schemas.js';

export type Reembolso = z.infer<typeof reembolsoSchema>;
export type ReembolsoAdmin = z.infer<typeof reembolsoAdminSchema>;
export type IniciarPagoRespuesta = z.infer<typeof iniciarPagoRespuestaSchema>;
export type VerificarPagoRespuesta = z.infer<typeof verificarPagoRespuestaSchema>;
export type PagoPedido = z.infer<typeof pagoPedidoSchema>;
