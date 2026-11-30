import type { EstadoPuesto, MotivoCerrada } from '@mercado/shared';
import { ROTULO_ESTADO_PUESTO, ROTULO_MOTIVO_CERRADA } from '@/lib/formato';

const BASE = 'inline-flex items-center rounded-control border px-2 py-0.5 text-xs font-semibold';

const COLOR_ESTADO: Record<EstadoPuesto, string> = {
  ACTIVO: 'border-exito-borde bg-exito-fondo text-exito',
  INACTIVO: 'border-borde bg-superficie text-secundario',
  SUSPENDIDO: 'border-error-borde bg-error-fondo text-error',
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
      {motivo && <span className="text-secundario">{ROTULO_MOTIVO_CERRADA[motivo]}</span>}
    </span>
  );
}
