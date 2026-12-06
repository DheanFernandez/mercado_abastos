import type { Pedido, Subpedido } from '@mercado/shared';
import type { ReactNode } from 'react';
import { formatoCantidadTexto } from '@/lib/carrito/cantidad';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { fechaLima } from '@/lib/formato';
import { InsigniaEstadoPago } from '@/components/pagos/insignia-estado-pago';
import { EstadoBadge } from '@/components/ui/estado-badge';
import { etiquetaPuesto } from '@/lib/nombre-puesto';

/**
 * "Reembolsado" en un subpedido (spec 008): el pedido se reembolsó por completo, o se reembolsó este puesto
 * (rechazado o cancelado dentro de un pedido pagado).
 */
export function subpedidoReembolsado(sub: Subpedido): boolean {
  const p = sub.orderPaymentStatus;
  if (p === 'REEMBOLSADO') return true;
  return p === 'REEMBOLSADO_PARCIAL' && (sub.status === 'RECHAZADO' || sub.status === 'CANCELADO');
}

/** Ítems, subtotal y motivo de un subpedido. `children` son las acciones (cancelar, aceptar…). */
export function ResumenSubpedido({
  subpedido,
  mostrarPuesto = true,
  children,
}: {
  subpedido: Subpedido;
  mostrarPuesto?: boolean;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label={`Subpedido de ${subpedido.stall.name}`}
      className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-background shadow-sm p-3"
      data-estado={subpedido.status}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold break-words">
          {mostrarPuesto ? etiquetaPuesto(subpedido.stall) : 'Pedido'}
        </h3>
        <span className="flex flex-wrap items-center gap-1">
          <EstadoBadge
            entrada={{
              tipo: 'subpedido',
              estado: subpedido.status,
              pago: subpedido.orderPaymentStatus ?? 'PAGADO',
            }}
          />
          {subpedidoReembolsado(subpedido) && <InsigniaEstadoPago estado="REEMBOLSADO" />}
        </span>
      </div>
      {subpedido.customerName && (
        <p className="text-sm break-words">Cliente: {subpedido.customerName}</p>
      )}
      <ul className="flex flex-col gap-1 text-sm">
        {subpedido.items.map((item) => (
          <li key={item.productId} className="flex justify-between gap-3">
            <span className="min-w-0 break-words">
              {item.name} · {formatoCantidadTexto(item.quantity, item.saleMode)}
            </span>
            <span className="shrink-0 tabular-nums">{formatoPrecio(item.subtotalCents)}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-3 text-sm font-semibold">
        <span>Subtotal</span>
        <span className="tabular-nums">{formatoPrecio(subpedido.subtotalCents)}</span>
      </p>
      {subpedido.reason && (
        <p className="text-sm break-words">
          <span className="font-semibold">Motivo:</span> {subpedido.reason}
        </p>
      )}
      {subpedido.settledCents !== undefined && subpedido.settledCents !== null && (
        <p className="text-sm font-semibold" data-testid="recogido-pagado">
          Recogido · pagado {formatoPrecio(subpedido.settledCents)}
        </p>
      )}
      {children}
    </section>
  );
}

/** Encabezado de un pedido: fecha, estado general y total. */
export function CabeceraPedido({ pedido }: { pedido: Pedido }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span
          data-testid="pedido-codigo"
          className="font-mono text-lg font-extrabold tracking-wider"
        >
          {pedido.code}
        </span>
      </p>
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-secundario">
          {fechaLima(pedido.createdAt)}
          {pedido.customerName ? ` · ${pedido.customerName}` : ''}
        </span>
        <span className="flex flex-wrap items-center gap-1">
          <EstadoBadge
            entrada={{
              tipo: 'pedido',
              estado: pedido.status,
              pago: pedido.paymentStatus,
              subpedidos: pedido.subOrders.map((x) => x.status),
            }}
          />
        </span>
      </p>
      {pedido.shippingCents > 0 && (
        <p className="flex justify-between gap-3 text-sm text-secundario">
          <span>Incluye envío</span>
          <span className="tabular-nums">{formatoPrecio(pedido.shippingCents)}</span>
        </p>
      )}
      <p className="flex justify-between gap-3 text-lg font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{formatoPrecio(pedido.totalCents)}</span>
      </p>
    </div>
  );
}
