import { redirect } from 'next/navigation';

/** Mercado Pago pudo devolver al cliente sin el id del pedido: se le muestra Mis pedidos, nunca una página vacía (FR-027). */
export default function RegresoSinPedido() {
  redirect('/pedidos');
}
