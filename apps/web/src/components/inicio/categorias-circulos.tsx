'use client';

import Link from 'next/link';
import { IconoCategoria } from '@/components/ui/icono-categoria';
import { ImagenConFallback } from '@/components/ui/imagen-con-fallback';
import { Alerta } from '@/components/ui/ui';
import { fondoCategoria } from '@/lib/categoria-estilo';
import { listarCategoriasPublicas } from '@/lib/marketplace/api';
import { useCarga } from '@/lib/use-carga';

const MAXIMO = 8;

/**
 * Categorías con productos disponibles (la API ya las filtra y ordena por `orden`): hasta 8 en una fila que se desliza
 * en móvil. Cada círculo lleva el color pastel de su categoría y su foto (o su icono si falta).
 */
export function CategoriasCirculos() {
  const categorias = useCarga(listarCategoriasPublicas, 'categorias');
  return (
    <section aria-labelledby="titulo-categorias" className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <h2 id="titulo-categorias" className="titulo-ambar text-2xl font-extrabold">
          Categorías
        </h2>
        <Link href="/catalogo" className="text-sm font-bold text-primario hover:underline">
          Ver todo
        </Link>
      </div>
      {categorias.error && <Alerta>{categorias.error}</Alerta>}
      {categorias.cargando && <div aria-hidden="true" className="esqueleto h-28 w-full" />}
      {categorias.datos && (
        <ul
          data-testid="categorias-circulos"
          className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0"
        >
          {categorias.datos.slice(0, MAXIMO).map((c) => (
            <li key={c.id} className="shrink-0">
              <Link
                href={`/catalogo?categoria=${encodeURIComponent(c.slug)}`}
                className="flex w-24 flex-col items-center gap-2 text-center text-sm font-bold"
              >
                <ImagenConFallback
                  src={c.imageUrl}
                  alt=""
                  fondo={fondoCategoria(c.slug)}
                  icono={<IconoCategoria slug={c.slug} />}
                  inicial={c.name}
                  className="size-20 rounded-pildora border border-borde shadow-sm"
                />
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
