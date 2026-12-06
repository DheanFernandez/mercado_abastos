import type {
  Cotizacion,
  CotizarInput,
  CrearPedidoInput,
  EstadoSubpedido,
  PaginaPedidos,
  PaginaSubpedidos,
  Pedido,
  Subpedido,
} from '@mercado/shared';
import { api } from '@/lib/auth/api-client';

// Operaciones de pedidos de specs/005-marketplace-pedidos/contracts/openapi.yaml. La API vuelve a validar y a
// comprobar permisos en cada una; aquí solo se tipan.

const id = (valor: string) => encodeURIComponent(valor);

function pagina(cursor?: string, extra: Record<string, string | undefined> = {}): string {
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries(extra)) if (valor) params.set(clave, valor);
  if (cursor) params.set('after', cursor);
  const texto = params.toString();
  return texto ? `?${texto}` : '';
}

/** Tiempo máximo de espera al confirmar un pedido (la respuesta puede perderse; ver `claveDeCarrito`). */
export const TIEMPO_CREAR_PEDIDO_MS = 15_000;

/** Crea el pedido. La misma `claveIdempotencia` con el mismo contenido devuelve el mismo pedido (200). */
export const crearPedido = (datos: CrearPedidoInput, claveIdempotencia: string) =>
  api<Pedido>('/orders', {
    metodo: 'POST',
    cuerpo: datos,
    cabeceras: { 'Idempotency-Key': claveIdempotencia },
    tiempoLimiteMs: TIEMPO_CREAR_PEDIDO_MS,
  });

/**
 * Subtotales por puesto, envío y total que tendría el pedido (FR-025). No reserva stock ni exige `Idempotency-Key`.
 * La pantalla muestra estos importes tal cual: no los recalcula.
 */
export const cotizar = (items: CotizarInput['items']) =>
  api<Cotizacion>('/orders/cotizar', { metodo: 'POST', cuerpo: { items } });

// Cliente
export const listarMisPedidos = (cursor?: string) =>
  api<PaginaPedidos>(`/me/orders${pagina(cursor)}`);
export const verMiPedido = (orderId: string) => api<Pedido>(`/me/orders/${id(orderId)}`);
export const cancelarSubpedido = (orderId: string, subOrderId: string) =>
  api<Pedido>(`/me/orders/${id(orderId)}/sub-orders/${id(subOrderId)}/cancel`, {
    metodo: 'POST',
  });

// Comerciante
export const listarBandeja = (estado?: EstadoSubpedido, cursor?: string) =>
  api<PaginaSubpedidos>(`/me/sub-orders${pagina(cursor, { status: estado })}`);
const transicion = (subOrderId: string, accion: string, cuerpo?: unknown) =>
  api<Subpedido>(`/me/sub-orders/${id(subOrderId)}/${accion}`, { metodo: 'POST', cuerpo });
export const aceptarSubpedido = (subOrderId: string) => transicion(subOrderId, 'accept');
export const rechazarSubpedido = (subOrderId: string, motivo: string) =>
  transicion(subOrderId, 'reject', { reason: motivo });
export const marcarSubpedidoListo = (subOrderId: string) => transicion(subOrderId, 'ready');

// Admin (solo lectura)
export const listarTodosLosPedidos = (cursor?: string, codigo?: string) =>
  api<PaginaPedidos>(`/orders${pagina(cursor, { code: codigo })}`);
