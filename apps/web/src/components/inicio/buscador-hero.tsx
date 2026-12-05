'use client';

import { MAX_BUSQUEDA } from '@mercado/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { IconoBuscar } from '@/components/ui/iconos';

/** Buscador grande del hero: lleva al catálogo con `?q=`. */
export function BuscadorHero() {
  const router = useRouter();
  const [texto, setTexto] = useState('');
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const q = texto.trim();
        router.push(q ? `/catalogo?q=${encodeURIComponent(q)}` : '/catalogo');
      }}
      className="flex w-full max-w-xl items-center gap-2 rounded-pildora bg-background p-1.5 shadow-lg"
    >
      <label htmlFor="buscador-hero" className="sr-only">
        Buscar productos en todo el mercado
      </label>
      <IconoBuscar className="ml-3 shrink-0 text-secundario" />
      <input
        id="buscador-hero"
        type="search"
        enterKeyHint="search"
        placeholder="Busca papa, palta, queso, quinua…"
        maxLength={MAX_BUSQUEDA}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        className="h-11 min-w-0 flex-1 bg-transparent px-1 text-sm text-texto sm:text-base placeholder:text-secundario focus:outline-none"
      />
      <button
        type="submit"
        className="inline-flex h-11 shrink-0 items-center rounded-pildora bg-primario px-4 sm:px-5 font-bold text-white transition-colors hover:bg-primario-hover"
      >
        Buscar
      </button>
    </form>
  );
}
