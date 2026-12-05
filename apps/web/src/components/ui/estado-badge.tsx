import { estadoVisible, type EntradaEstadoVisible, type TonoEstado } from '@mercado/shared';

const TONOS: Record<TonoEstado, string> = {
  aviso: 'border-aviso-borde bg-aviso-fondo text-aviso',
  exito: 'border-exito-borde bg-exito-fondo text-exito',
  peligro: 'border-peligro-borde bg-peligro-fondo text-peligro',
  neutro: 'border-neutro-borde bg-neutro-fondo text-neutro',
  info: 'border-primario-claro bg-primario-claro text-primario-hover',
};

/** Etiqueta única del estado (FR-006): siempre texto además del color. */
export function EstadoBadge({ entrada }: { entrada: EntradaEstadoVisible }) {
  const { label, tone } = estadoVisible(entrada);
  return (
    <span
      data-testid="etiqueta-estado"
      data-estado-pago={entrada.tipo === 'pedido' ? entrada.pago : undefined}
      className={`inline-flex items-center rounded-pildora border px-2.5 py-0.5 text-xs font-bold ${TONOS[tone]}`}
    >
      <span aria-hidden="true" className="mr-1.5 size-1.5 rounded-pildora bg-current" />
      {label}
    </span>
  );
}
