import type { EstadoPuesto, MotivoCerrada } from '@mercado/shared';
import { ROTULO_ESTADO_PUESTO, ROTULO_MOTIVO_CERRADA } from '@/lib/formato';

const BASE = 'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium';

const COLOR_ESTADO: Record<EstadoPuesto, string> = {
  ACTIVO: 'border-green-600/40 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300',
  INACTIVO:
    'border-black/15 bg-zinc-50 text-zinc-700 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-300',
  SUSPENDIDO: 'border-red-600/40 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300',
};

/** Estado del puesto (FR-005). */
export function InsigniaEstadoPuesto({ estado }: { estado: EstadoPuesto }) {
  return <span className={`${BASE} ${COLOR_ESTADO[estado]}`}>{ROTULO_ESTADO_PUESTO[estado]}</span>;
}

/** Si la tienda está abierta para los clientes y, si no, por qué (FR-022). */
export function InsigniaTienda({
  abierta,
  motivo,
}: {
  abierta: boolean;
  motivo: MotivoCerrada | null;
}) {
  if (abierta) {
    return <span className={`${BASE} ${COLOR_ESTADO.ACTIVO}`}>Tienda abierta</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs">
      <span className={`${BASE} ${COLOR_ESTADO.INACTIVO}`}>Tienda cerrada</span>
      {motivo && (
        <span className="text-zinc-600 dark:text-zinc-400">{ROTULO_MOTIVO_CERRADA[motivo]}</span>
      )}
    </span>
  );
}
