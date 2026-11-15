'use client';

import type { ModoVenta } from '@mercado/shared';
import { MAXIMO_MILESIMAS, formatoCantidad, minimoDe, pasoDe } from '@/lib/carrito/cantidad';

/**
 * Cantidad con botones −/+ de 44 px: de 0,25 en 0,25 kg por kilo y de 1 en 1 por unidad (FR-008). No se
 * escribe a mano, así que no hay cantidades inválidas. `minimo` permite que en el carrito el "−" se
 * detenga en la cantidad mínima (para quitar existe un botón aparte).
 */
export function SelectorCantidad({
  nombre,
  modo,
  valor,
  alCambiar,
}: {
  nombre: string;
  modo: ModoVenta;
  valor: number;
  alCambiar: (milesimas: number) => void;
}) {
  const paso = pasoDe(modo);
  const minimo = minimoDe(modo);
  const boton =
    'inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-black/20 text-xl leading-none disabled:opacity-40 dark:border-white/25';
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Cantidad de ${nombre}`}>
      <button
        type="button"
        aria-label={`Quitar ${formatoCantidad(paso, modo)} de ${nombre}`}
        disabled={valor - paso < minimo}
        onClick={() => alCambiar(valor - paso)}
        className={boton}
      >
        −
      </button>
      <output
        aria-live="polite"
        className="min-w-20 px-1 text-center font-medium tabular-nums"
        data-testid="cantidad"
      >
        {formatoCantidad(valor, modo)}
      </output>
      <button
        type="button"
        aria-label={`Agregar ${formatoCantidad(paso, modo)} de ${nombre}`}
        disabled={valor + paso > MAXIMO_MILESIMAS}
        onClick={() => alCambiar(valor + paso)}
        className={boton}
      >
        +
      </button>
    </div>
  );
}
