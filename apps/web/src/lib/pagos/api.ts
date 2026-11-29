import type {
  EstadoReembolso,
  IniciarPagoRespuesta,
  PagoPedido,
  ReembolsoAdmin,
  VerificarPagoRespuesta,
} from '@mercado/shared';
import { api } from '@/lib/auth/api-client';

// Operaciones de pago de specs/008-pago-mercadopago/contracts/openapi.yaml. La API decide y vuelve a validar todo;
// la web solo redirige a la dirección de pago que ella devuelve (nunca ve el token ni datos de tarjeta).

const id = (valor: string) => encodeURIComponent(valor);

/** Crear la preferencia llama a Mercado Pago (hasta 10 s): se da un margen antes de cortar la espera. */
const TIEMPO_PAGAR_MS = 20_000;

/** "Pagar con Mercado Pago": crea (o reutiliza) la preferencia del pedido y devuelve a dónde ir. */
export const iniciarPago = (orderId: string) =>
  api<IniciarPagoRespuesta>(`/orders/${id(orderId)}/pagar`, {
    metodo: 'POST',
    tiempoLimiteMs: TIEMPO_PAGAR_MS,
  });

/** Consulta a Mercado Pago y aplica el pago aprobado, igual que el webhook (fallback si el aviso no llega). */
export const verificarPago = (orderId: string) =>
  api<VerificarPagoRespuesta>(`/orders/${id(orderId)}/verificar-pago`, {
    metodo: 'POST',
    tiempoLimiteMs: TIEMPO_PAGAR_MS,
  });

export const verPagoPedido = (orderId: string) => api<PagoPedido>(`/orders/${id(orderId)}/pago`);

/** Cancela un pedido sin pagar (el stock vuelve; no hay reembolso). */
export const cancelarPedidoNoPagado = (orderId: string) =>
  api<PagoPedido>(`/orders/${id(orderId)}/cancelar`, { metodo: 'POST' });

// Admin
export const listarReembolsosAdmin = (estado?: EstadoReembolso) =>
  api<ReembolsoAdmin[]>(`/admin/refunds${estado ? `?estado=${estado}` : ''}`);

export const reintentarReembolso = (reembolsoId: string) =>
  api<ReembolsoAdmin>(`/admin/refunds/${id(reembolsoId)}/reintentar`, {
    metodo: 'POST',
    tiempoLimiteMs: TIEMPO_PAGAR_MS,
  });
