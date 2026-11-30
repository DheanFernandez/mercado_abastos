'use client';

import { MAX_BUSQUEDA } from '@mercado/shared';
import { useId, useState } from 'react';
import { Boton } from '@/components/ui/ui';

/** Búsqueda por nombre (sin mayúsculas ni tildes la resuelve el servidor). Se envía con el botón o Enter. */
export function Buscador({
  etiqueta = 'Buscar productos',
  inicial = '',
  alBuscar,
}: {
  etiqueta?: string;
  inicial?: string;
  alBuscar: (texto: string) => void;
}) {
  const id = useId();
  const [texto, setTexto] = useState(inicial);
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        alBuscar(texto.trim());
      }}
      className="flex items-center gap-2"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <label htmlFor={id} className="sr-only">
          {etiqueta}
        </label>
        <input
          id={id}
          type="search"
          enterKeyHint="search"
          placeholder={etiqueta}
          maxLength={MAX_BUSQUEDA}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="h-11 w-full min-w-0 rounded-control border border-borde bg-background px-3 text-base placeholder:text-secundario"
        />
      </div>
      <Boton type="submit">Buscar</Boton>
    </form>
  );
}
