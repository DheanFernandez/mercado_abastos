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
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
        {opcional && (
          <span className="font-normal text-zinc-600 dark:text-zinc-400"> (opcional)</span>
        )}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={maximo + 50}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-ayuda`}
        className={`w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base ${
          error ? 'border-red-600' : 'border-black/20 dark:border-white/25'
        }`}
      />
      <p id={`${id}-ayuda`} className="flex justify-between gap-2 text-sm">
        {error ? (
          <span role="alert" className="text-red-700 dark:text-red-400">
            {error}
          </span>
        ) : (
          <span className="text-zinc-600 dark:text-zinc-400">
            Entre {MIN} y {maximo} caracteres; queda en el historial.
          </span>
        )}
        <span className="shrink-0 text-zinc-600 tabular-nums dark:text-zinc-400">
          {largo}/{maximo}
        </span>
      </p>
    </div>
  );
}
