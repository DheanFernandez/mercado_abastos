'use client';

import { estadoVisible, type Pedido } from '@mercado/shared';
import { FilaPedido } from './fila-pedido';

const esTerminal = (p: Pedido) =>
  estadoVisible({
    tipo: 'pedido',
    estado: p.status,
    pago: p.paymentStatus,
    subpedidos: p.subOrders.map((s) => s.status),
  }).terminal;

function Seccion({ titulo, pedidos }: { titulo: string; pedidos: Pedido[] }) {
  if (pedidos.length === 0) return null;
  return (
    <section aria-label={titulo} className="flex flex-col gap-3">
      <h2 className="text-lg font-extrabold">
        {titulo} <span className="text-sm font-medium text-secundario">({pedidos.length})</span>
      </h2>
      <ul className="flex flex-col gap-2">
        {pedidos.map((p) => (
          <FilaPedido key={p.id} pedido={p} />
        ))}
      </ul>
    </section>
  );
}

/** Pedidos separados en "En curso" (no terminales según `estadoVisible`) y "Anteriores". */
export function ListaPedidos({ pedidos }: { pedidos: Pedido[] }) {
  return (
    <>
      <Seccion titulo="En curso" pedidos={pedidos.filter((p) => !esTerminal(p))} />
      <Seccion titulo="Anteriores" pedidos={pedidos.filter(esTerminal)} />
    </>
  );
}
