'use client';

import { useId } from 'react';

const MIN = 5;
const MAX_DEFECTO = 500;

/**
 * Motivo de un cambio que queda en el historial (FR-006, FR-014): de 5 a 500 caracteres, con contador.
 * La validación la hace el esquema compartido; aquí solo se muestra.
 */
export function CampoMotivo({
  etiqueta = 'Motivo',
  value,
  onChange,
  error,
  opcional = false,
  maximo = MAX_DEFECTO,
}: {
  etiqueta?: string;
  value: string;
  onChange: (valor: string) => void;
  error?: string;
  opcional?: boolean;
  /** Largo máximo; 500 por defecto (el rechazo de un pedido admite 200). */
  maximo?: number;
}) {
  const id = useId();
  const largo = Array.from(value.trim()).length;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold">
        {etiqueta}
        {opcional && <span className="font-normal text-secundario"> (opcional)</span>}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={maximo + 50}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-ayuda`}
        className={`w-full min-w-0 rounded-control border bg-background px-3 py-2 text-base ${
          error ? 'border-error' : 'border-borde'
        }`}
      />
      <p id={`${id}-ayuda`} className="flex justify-between gap-2 text-sm">
        {error ? (
          <span role="alert" className="text-error">
            {error}
          </span>
        ) : (
          <span className="text-secundario">
            Entre {MIN} y {maximo} caracteres; queda en el historial.
          </span>
        )}
        <span className="shrink-0 text-secundario tabular-nums">
          {largo}/{maximo}
        </span>
      </p>
    </div>
  );
}
