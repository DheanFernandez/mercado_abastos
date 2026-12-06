'use client';

import { formatearFecha, type Pedido } from '@mercado/shared';
import Link from 'next/link';
import { BotonPagar } from '@/components/pagos/boton-pagar';
import { ContadorExpiracion } from '@/components/pagos/contador-expiracion';
import { EstadoBadge } from '@/components/ui/estado-badge';
import { formatoPrecio } from '@/lib/catalogo/precio';

/**
 * Recarga la lista UNA vez por pedido cuando su cuenta regresiva llega a cero (para ver el estado real). Si el reloj
 * del navegador va adelantado y el servidor aún no lo venció, no se vuelve a recargar en bucle.
 */
function recargarUnaVez(pedidoId: string): void {
  const clave = `venc-${pedidoId}`;
  try {
    if (window.sessionStorage.getItem(clave)) return;
    window.sessionStorage.setItem(clave, '1');
  } catch {
    return; // sin almacenamiento no se arriesga a un bucle
  }
  window.location.reload();
}

/**
 * Un pedido en la lista: código, fecha, cuántos puestos, UNA etiqueta de estado, total y flecha. Si falta pagar,
 * la cuenta regresiva y "Pagar con Mercado Pago" van en la misma fila (FR-018).
 */
export function FilaPedido({ pedido }: { pedido: Pedido }) {
  const porPagar =
    pedido.paymentStatus === 'PENDIENTE_PAGO' || pedido.paymentStatus === 'RECHAZADO_PAGO';
  const puestos = pedido.subOrders.length;
  return (
    <li
      data-testid="fila-pedido"
      className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-background p-3 shadow-sm"
    >
      <Link
        href={`/pedidos/${pedido.id}`}
        className="flex items-center gap-3"
        aria-label={`Pedido ${pedido.code}`}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span data-testid="fila-codigo" className="font-mono font-extrabold tracking-wider">
              {pedido.code}
            </span>
            <EstadoBadge
              entrada={{
                tipo: 'pedido',
                estado: pedido.status,
                pago: pedido.paymentStatus,
                subpedidos: pedido.subOrders.map((s) => s.status),
              }}
            />
          </span>
          <span className="text-sm text-secundario">
            {formatearFecha(pedido.createdAt)} · {puestos} {puestos === 1 ? 'puesto' : 'puestos'}
          </span>
        </div>
        <span className="shrink-0 font-extrabold tabular-nums">
          {formatoPrecio(pedido.totalCents)}
        </span>
        <span aria-hidden="true" className="text-xl text-secundario">
          ›
        </span>
      </Link>
      {porPagar && (
        <div className="flex flex-col gap-2" data-testid="pago-pendiente">
          {pedido.paymentExpiresAt && (
            <ContadorExpiracion
              expiraEn={pedido.paymentExpiresAt}
              alVencer={() => recargarUnaVez(pedido.id)}
            />
          )}
          <BotonPagar
            orderId={pedido.id}
            alCambiar={() => window.location.reload()}
            texto={
              pedido.paymentStatus === 'RECHAZADO_PAGO'
                ? 'Reintentar el pago'
                : 'Pagar con Mercado Pago'
            }
          />
        </div>
      )}
    </li>
  );
}
