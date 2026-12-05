'use client';

import { IconoMas, IconoMenos } from './iconos';

/** Control de cantidad con − y +; respeta mínimo, máximo y salto del producto. Botones de 44 px. */
export function QuantityStepper({
  valor,
  onChange,
  paso = 1,
  minimo = 1,
  maximo,
  etiqueta = 'Cantidad',
  unidad,
}: {
  valor: number;
  onChange: (valor: number) => void;
  paso?: number;
  minimo?: number;
  maximo?: number;
  etiqueta?: string;
  unidad?: string;
}) {
  const redondear = (n: number) => Math.round(n * 1000) / 1000;
  const baja = redondear(valor - paso);
  const sube = redondear(valor + paso);
  const puedeBajar = baja >= minimo;
  const puedeSubir = maximo === undefined || sube <= maximo;
  const boton =
    'inline-flex size-11 items-center justify-center rounded-control border border-borde bg-background transition-colors hover:bg-superficie disabled:pointer-events-none disabled:opacity-40';
  return (
    <div role="group" aria-label={etiqueta} className="inline-flex items-center gap-2">
      <button
        type="button"
        className={boton}
        aria-label={`Quitar ${paso}`}
        disabled={!puedeBajar}
        onClick={() => onChange(baja)}
      >
        <IconoMenos />
      </button>
      <output aria-live="polite" className="min-w-14 text-center font-bold tabular-nums">
        {valor}
        {unidad ? ` ${unidad}` : ''}
      </output>
      <button
        type="button"
        className={boton}
        aria-label={`Añadir ${paso}`}
        disabled={!puedeSubir}
        onClick={() => onChange(sube)}
      >
        <IconoMas />
      </button>
    </div>
  );
}
