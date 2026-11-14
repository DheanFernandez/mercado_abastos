'use client';

import { DIAS_SEMANA, type DiaSemana, type Horario } from '@mercado/shared';
import { useId } from 'react';
import { ROTULO_DIA } from '@/lib/formato';

/** Un día mientras se edita: conserva las horas aunque se marque cerrado, por si se desmarca. */
export interface DiaEditable {
  day: DiaSemana;
  closed: boolean;
  opensAt: string;
  closesAt: string;
}

const APERTURA = '06:00';
const CIERRE = '14:00';

export function aEditable(horario: Horario): DiaEditable[] {
  return DIAS_SEMANA.map((day, i) => {
    const dia = horario[i];
    return dia && !dia.closed
      ? { day, closed: false, opensAt: dia.opensAt, closesAt: dia.closesAt }
      : { day, closed: true, opensAt: APERTURA, closesAt: CIERRE };
  });
}

/** Forma que espera la API (FR-020): un día cerrado no lleva horas. */
export function aHorario(dias: DiaEditable[]): Horario {
  return dias.map((d) =>
    d.closed
      ? { day: d.day, closed: true as const }
      : { day: d.day, closed: false as const, opensAt: d.opensAt, closesAt: d.closesAt },
  );
}

function Dia({
  dia,
  error,
  deshabilitado,
  alCambiar,
}: {
  dia: DiaEditable;
  error?: string;
  deshabilitado?: boolean;
  alCambiar: (dia: DiaEditable) => void;
}) {
  const id = useId();
  const nombre = ROTULO_DIA[dia.day];
  return (
    <li className="flex flex-col gap-2 border-b border-black/10 py-3 last:border-b-0 dark:border-white/15">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">{nombre}</span>
        <label className="inline-flex h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={dia.closed}
            disabled={deshabilitado}
            onChange={(e) => alCambiar({ ...dia, closed: e.target.checked })}
          />
          Cerrado
        </label>
      </div>
      {!dia.closed && (
        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${id}-abre`} className="text-sm">
              Abre ({nombre.toLowerCase()})
            </label>
            <input
              id={`${id}-abre`}
              type="time"
              value={dia.opensAt}
              disabled={deshabilitado}
              aria-invalid={error ? true : undefined}
              onChange={(e) => alCambiar({ ...dia, opensAt: e.target.value })}
              className="h-11 w-full min-w-0 rounded-lg border border-black/20 bg-background px-2 text-base dark:border-white/25"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${id}-cierra`} className="text-sm">
              Cierra ({nombre.toLowerCase()})
            </label>
            <input
              id={`${id}-cierra`}
              type="time"
              value={dia.closesAt}
              disabled={deshabilitado}
              aria-invalid={error ? true : undefined}
              onChange={(e) => alCambiar({ ...dia, closesAt: e.target.value })}
              className="h-11 w-full min-w-0 rounded-lg border border-black/20 bg-background px-2 text-base dark:border-white/25"
            />
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </li>
  );
}

/**
 * Horario de lunes a domingo (FR-020), apilado para 360–412 px. `errores` usa las claves de la API y del
 * esquema compartido: `hours.0` … `hours.6` para cada día y `hours` para el horario entero.
 */
export function EditorHorario({
  dias,
  errores,
  deshabilitado,
  alCambiar,
}: {
  dias: DiaEditable[];
  errores: Record<string, string>;
  deshabilitado?: boolean;
  alCambiar: (dias: DiaEditable[]) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-sm font-medium">Horario</legend>
      {errores.hours && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {errores.hours}
        </p>
      )}
      <ul className="flex flex-col">
        {dias.map((dia, i) => (
          <Dia
            key={dia.day}
            dia={dia}
            deshabilitado={deshabilitado}
            error={errores[`hours.${i}`]}
            alCambiar={(nuevo) => alCambiar(dias.map((d, j) => (j === i ? nuevo : d)))}
          />
        ))}
      </ul>
    </fieldset>
  );
}
