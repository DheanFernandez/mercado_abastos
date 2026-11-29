import type { Reembolso } from '@mercado/shared';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { fechaLima } from '@/lib/formato';

const TIPO: Record<Reembolso['tipo'], string> = {
  SUBPEDIDO: 'Puesto rechazado o cancelado',
  ENVIO: 'Envío',
  TOTAL: 'Pedido completo',
  DUPLICADO: 'Pago duplicado',
};

const ESTADO: Record<Reembolso['estado'], string> = {
  SOLICITADO: 'En proceso',
  COMPLETADO: 'Devuelto',
  FALLIDO: 'Pendiente (lo estamos resolviendo)',
};

/** Reembolsos de un pedido para el cliente: monto, motivo y estado (spec 008, FR-020). */
export function ListaReembolsos({ reembolsos }: { reembolsos: Reembolso[] }) {
  if (reembolsos.length === 0) return null;
  return (
    <section aria-label="Reembolsos" className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">Reembolsos</h2>
      <ul className="flex flex-col gap-2">
        {reembolsos.map((r) => (
          <li
            key={r.id}
            data-estado-reembolso={r.estado}
            className="flex flex-col gap-1 rounded-xl border border-black/10 p-3 text-sm dark:border-white/15"
          >
            <span className="flex justify-between gap-3 font-medium">
              <span className="min-w-0 break-words">{TIPO[r.tipo]}</span>
              <span className="shrink-0 tabular-nums">{formatoPrecio(r.montoCents)}</span>
            </span>
            <span className="text-zinc-600 dark:text-zinc-400">
              {ESTADO[r.estado]} · {fechaLima(r.creadoEn)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
