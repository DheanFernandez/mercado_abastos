'use client';

import { estadoVisible, formatearFecha, type Pedido } from '@mercado/shared';
import { useState } from 'react';
import { EstadoBadge } from '@/components/ui/estado-badge';
import { IconoCheck } from '@/components/ui/iconos';
import { Ticket } from '@/components/ui/ticket';
import { formatoPrecio } from '@/lib/catalogo/precio';

/** Estados de pago en los que el cliente ya pagó (con o sin reembolso posterior). */
const PAGADOS = ['PAGADO', 'REEMBOLSADO_PARCIAL', 'REEMBOLSADO'] as const;

/** PIN de entrega oculto por defecto; "Mostrar PIN" lo revela. Solo lo recibe el cliente dueño (spec 009). */
function PinEntrega({ pin }: { pin: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <section
      aria-label="PIN de entrega"
      className="flex flex-col gap-2 rounded-control bg-navy p-3 text-white"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-bold">Tu PIN de entrega</h3>
        <button
          type="button"
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
          className="rounded-control border border-white/40 px-3 py-1 text-sm font-semibold hover:bg-white/10"
        >
          {visible ? 'Ocultar PIN' : 'Mostrar PIN'}
        </button>
      </div>
      <p
        data-testid="ticket-pin"
        aria-label={visible ? `PIN ${pin.split('').join(' ')}` : 'PIN oculto'}
        className="text-center font-mono text-4xl font-extrabold tracking-[0.3em] tabular-nums"
      >
        {visible ? pin : '••••'}
      </p>
      <p className="text-sm text-white/80">
        Díselo al repartidor solo cuando recibas tu pedido. No lo compartas antes.
      </p>
    </section>
  );
}

/**
 * Ticket de confirmación del pedido (FR-016): código AYM-XXXXXX, estado único, fecha, dirección, envío, total y PIN.
 * Los importes son los del pedido tal cual; el total nunca se recalcula en la pantalla.
 */
export function TicketPedido({ pedido }: { pedido: Pedido }) {
  const pagado = (PAGADOS as readonly string[]).includes(pedido.paymentStatus);
  const visible = estadoVisible({
    tipo: 'pedido',
    estado: pedido.status,
    pago: pedido.paymentStatus,
    subpedidos: pedido.subOrders.map((s) => s.status),
  });
  return (
    <Ticket titulo="Comprobante">
      <div className="flex flex-col items-start gap-2">
        <span className="text-sm text-secundario">Código del pedido</span>
        <p
          data-testid="ticket-codigo"
          className="font-mono text-3xl font-extrabold tracking-wider break-all"
        >
          {pedido.code}
        </p>
        <EstadoBadge
          entrada={{
            tipo: 'pedido',
            estado: pedido.status,
            pago: pedido.paymentStatus,
            subpedidos: pedido.subOrders.map((s) => s.status),
          }}
        />
        <span className="sr-only">Estado: {visible.label}</span>
        {pedido.sandbox && (
          <span
            data-testid="ticket-sandbox"
            className="rounded-pildora border border-aviso-borde bg-aviso-fondo px-2.5 py-0.5 text-xs font-bold text-aviso"
          >
            Modo de prueba · sin dinero real
          </span>
        )}
      </div>
      <dl className="flex flex-col gap-1 text-sm">
        {pagado && (
          <div className="flex items-center gap-1 font-bold text-exito">
            <IconoCheck width={16} height={16} />
            Pago aprobado
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-secundario">Fecha</dt>
          <dd>{formatearFecha(pedido.createdAt)}</dd>
        </div>
      </dl>
      <p className="text-sm break-words">Entrega en: {pedido.deliveryAddress ?? 'Sin dirección'}</p>
      <div className="flex flex-col gap-1 border-t border-dashed border-borde pt-3">
        {pedido.shippingCents > 0 && (
          <p className="flex justify-between gap-3 text-sm text-secundario">
            <span>Incluye envío</span>
            <span className="tabular-nums" data-testid="ticket-envio">
              {formatoPrecio(pedido.shippingCents)}
            </span>
          </p>
        )}
        <p className="flex justify-between gap-3 text-xl font-extrabold">
          <span>Total</span>
          <span className="tabular-nums" data-testid="ticket-total">
            {formatoPrecio(pedido.totalCents)}
          </span>
        </p>
      </div>
      {pedido.deliveryPin && <PinEntrega pin={pedido.deliveryPin} />}
    </Ticket>
  );
}
