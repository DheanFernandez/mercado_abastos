import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

interface CampoProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  etiqueta: string;
  /** Error de este campo, en español, mostrado justo debajo (FR-041). */
  error?: string;
  ayuda?: ReactNode;
}

/** Campo de texto para móvil: etiqueta visible, 44 px de alto (táctil) y error junto al campo. */
export function Campo({ etiqueta, error, ayuda, className = '', ...props }: CampoProps) {
  const id = useId();
  const idError = `${id}-error`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? idError : undefined}
        className={`h-11 w-full min-w-0 rounded-lg border bg-background px-3 text-base ${
          error ? 'border-red-600' : 'border-black/20 dark:border-white/25'
        } ${className}`}
        {...props}
      />
      {ayuda && !error && <p className="text-sm text-zinc-600 dark:text-zinc-400">{ayuda}</p>}
      {error && (
        <p id={idError} role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

interface SelectorProps {
  etiqueta: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  opciones: { valor: string; texto: string }[];
  error?: string;
}

export function Selector({ etiqueta, value, onChange, opciones, error }: SelectorProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
      </label>
      <select
        id={id}
        value={value}
        onChange={onChange}
        aria-invalid={error ? true : undefined}
        className="h-11 w-full min-w-0 rounded-lg border border-black/20 bg-background px-3 text-base dark:border-white/25"
      >
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
