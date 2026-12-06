import { IconoCheck } from './iconos';

/** Pasos de un flujo (carrito → datos → pago): marca el actual con aria-current y los hechos con un check. */
export function Stepper({ pasos, actual }: { pasos: readonly string[]; actual: number }) {
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label="Progreso">
      {pasos.map((paso, i) => {
        const hecho = i < actual;
        const esActual = i === actual;
        return (
          <li
            key={paso}
            aria-current={esActual ? 'step' : undefined}
            className="flex items-center gap-2"
          >
            <span
              className={`inline-flex size-7 items-center justify-center rounded-pildora text-xs font-bold ${
                hecho || esActual
                  ? 'bg-primario text-white'
                  : 'border border-borde bg-background text-secundario'
              }`}
            >
              {hecho ? <IconoCheck width={14} height={14} /> : i + 1}
            </span>
            <span className={esActual ? 'font-bold' : 'text-secundario'}>{paso}</span>
            {i < pasos.length - 1 && <span aria-hidden="true" className="h-px w-4 bg-borde" />}
          </li>
        );
      })}
    </ol>
  );
}
