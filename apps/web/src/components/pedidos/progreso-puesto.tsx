'use client';

import type { Pedido, Subpedido } from '@mercado/shared';
import { formatearFecha } from '@mercado/shared';
import type { ReactNode } from 'react';
import { EstadoBadge } from '@/components/ui/estado-badge';
import { IconoCheck, IconoPuesto } from '@/components/ui/iconos';
import { formatoCantidadTexto } from '@/lib/carrito/cantidad';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { etiquetaPuesto } from '@/lib/nombre-puesto';

const ORDEN = ['PENDIENTE', 'ACEPTADO', 'LISTO', 'RECOGIDO', 'ENTREGADO'] as const;

/** Cuántos pasos del progreso ya ocurrieron según el estado del subpedido. */
function pasoAlcanzado(estado: Subpedido['status']): number {
  return ORDEN.indexOf(estado as (typeof ORDEN)[number]);
}

/**
 * Progreso de un puesto en el pedido: Pagado → Preparando → Listo → Recogido → Entregado, con la hora de cada paso
 * (`paidAt` del pedido y `times` del subpedido). Un subpedido cancelado o rechazado muestra su estado propio.
 */
export function ProgresoPuesto({
  pedido,
  subpedido,
  children,
}: {
  pedido: Pedido;
  subpedido: Subpedido;
  /** Acciones debajo (p. ej. "Cancelar este puesto" cuando la regla lo permite). */
  children?: ReactNode;
}) {
  const terminadoMal = subpedido.status === 'RECHAZADO' || subpedido.status === 'CANCELADO';
  const alcanzado = pasoAlcanzado(subpedido.status);
  const pagado = Boolean(pedido.paidAt);
  const pasos: { etiqueta: string; hora: string | null }[] = [
    { etiqueta: pagado ? 'Pagado' : 'Recibido', hora: pedido.paidAt ?? subpedido.createdAt },
    { etiqueta: 'Preparando', hora: subpedido.times.acceptedAt },
    { etiqueta: 'Listo', hora: subpedido.times.readyAt },
    { etiqueta: 'Recogido', hora: subpedido.times.pickedUpAt },
    { etiqueta: 'Entregado', hora: subpedido.times.deliveredAt },
  ];
  // "Preparando" se da por cumplido si el puesto marcó listo directamente (sin pasar por "Aceptar").
  const hecho = (i: number) => !terminadoMal && i <= alcanzado;
  const sinPagar =
    pedido.paymentStatus === 'PENDIENTE_PAGO' || pedido.paymentStatus === 'RECHAZADO_PAGO';

  return (
    <section
      aria-label={`Subpedido de ${subpedido.stall.name}`}
      data-estado={subpedido.status}
      className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-background p-4 shadow-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 font-extrabold break-words">
          <IconoPuesto width={18} height={18} className="shrink-0 text-primario" />
          {etiquetaPuesto(subpedido.stall)}
        </h3>
        <EstadoBadge
          entrada={{ tipo: 'subpedido', estado: subpedido.status, pago: pedido.paymentStatus }}
        />
      </header>

      {!terminadoMal && !sinPagar && (
        <ol aria-label="Progreso del puesto" className="flex flex-col gap-2">
          {pasos.map((paso, i) => {
            const ok = hecho(i);
            return (
              <li
                key={paso.etiqueta}
                data-paso={paso.etiqueta}
                data-hecho={ok ? 'true' : 'false'}
                aria-current={i === alcanzado ? 'step' : undefined}
                className="flex items-center gap-3 text-sm"
              >
                <span
                  className={`inline-flex size-6 shrink-0 items-center justify-center rounded-pildora text-xs font-bold ${
                    ok ? 'bg-primario text-white' : 'border border-borde text-secundario'
                  }`}
                >
                  {ok ? <IconoCheck width={13} height={13} /> : i + 1}
                </span>
                <span className={ok ? 'font-bold' : 'text-secundario'}>{paso.etiqueta}</span>
                {ok && paso.hora && (
                  <span className="ml-auto text-xs text-secundario">
                    {formatearFecha(paso.hora)}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {subpedido.reason && (
        <p className="text-sm break-words">
          <span className="font-semibold">Motivo:</span> {subpedido.reason}
        </p>
      )}

      <ul className="flex flex-col gap-1 border-t border-dashed border-borde pt-3 text-sm">
        {subpedido.items.map((item) => (
          <li key={item.productId} className="flex justify-between gap-3">
            <span className="min-w-0 break-words">
              {item.name} · {formatoCantidadTexto(item.quantity, item.saleMode)}
            </span>
            <span className="shrink-0 tabular-nums">{formatoPrecio(item.subtotalCents)}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-3 font-bold">
        <span>Subtotal del puesto</span>
        <span className="tabular-nums">{formatoPrecio(subpedido.subtotalCents)}</span>
      </p>
      {children}
    </section>
  );
}
