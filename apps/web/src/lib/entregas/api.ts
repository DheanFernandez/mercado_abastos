import type {
  EntregaRepartidor,
  MisEntregas,
  PaginaDisponibles,
  ResumenAdmin,
} from '@mercado/shared';
import { api } from '@/lib/auth/api-client';

// Operaciones de specs/009-repartidor-entrega/contracts/openapi.yaml. La API vuelve a validar y a comprobar
// permisos en cada una; aquí solo se tipan.

const id = (valor: string) => encodeURIComponent(valor);

// Repartidor
export const listarDisponibles = () => api<PaginaDisponibles>('/me/deliveries/available');
export const listarMisEntregas = () => api<MisEntregas>('/me/deliveries');
export const tomarPedido = (orderId: string) =>
  api<EntregaRepartidor>(`/me/deliveries/${id(orderId)}/take`, { metodo: 'POST' });
export const recogerSubpedido = (orderId: string, subOrderId: string) =>
  api<EntregaRepartidor>(`/me/deliveries/${id(orderId)}/sub-orders/${id(subOrderId)}/pickup`, {
    metodo: 'POST',
  });
export const entregarPedido = (orderId: string, pin: string) =>
  api<EntregaRepartidor>(`/me/deliveries/${id(orderId)}/deliver`, {
    metodo: 'POST',
    cuerpo: { pin },
  });

// Admin
export const verResumen = (desde?: string, hasta?: string) => {
  const params = new URLSearchParams();
  if (desde) params.set('from', desde);
  if (hasta) params.set('to', hasta);
  const texto = params.toString();
  return api<ResumenAdmin>(`/admin/summary${texto ? `?${texto}` : ''}`);
};
export const liberarAsignacion = (orderId: string) =>
  api(`/admin/orders/${id(orderId)}/release`, { metodo: 'POST' });
export const desbloquearEntrega = (orderId: string) =>
  api(`/admin/orders/${id(orderId)}/unlock-delivery`, { metodo: 'POST' });
