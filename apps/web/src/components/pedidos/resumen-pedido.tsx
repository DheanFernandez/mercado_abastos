import type { Pedido, Subpedido } from '@mercado/shared';
import type { ReactNode } from 'react';
import { formatoCantidadTexto } from '@/lib/carrito/cantidad';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { fechaLima } from '@/lib/formato';
import { InsigniaEstadoPedido } from './insignia-estado-pedido';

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
      className="flex flex-col gap-2 rounded-xl border border-black/10 p-3 dark:border-white/15"
      data-estado={subpedido.status}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium break-words">
          {mostrarPuesto ? `${subpedido.stall.name} (${subpedido.stall.code})` : 'Pedido'}
        </h3>
        <InsigniaEstadoPedido estado={subpedido.status} />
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
      <p className="flex justify-between gap-3 text-sm font-medium">
        <span>Subtotal</span>
        <span className="tabular-nums">{formatoPrecio(subpedido.subtotalCents)}</span>
      </p>
      {subpedido.reason && (
        <p className="text-sm break-words">
          <span className="font-medium">Motivo:</span> {subpedido.reason}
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
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          {fechaLima(pedido.createdAt)}
          {pedido.customerName ? ` · ${pedido.customerName}` : ''}
        </span>
        <InsigniaEstadoPedido estado={pedido.status} />
      </p>
      <p className="flex justify-between gap-3 text-lg font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{formatoPrecio(pedido.totalCents)}</span>
      </p>
    </div>
  );
}
