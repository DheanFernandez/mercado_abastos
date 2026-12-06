'use client';

import Link from 'next/link';
import { GrillaProductos } from '@/components/catalogo/grilla-productos';
import { buscarProductos } from '@/lib/marketplace/api';
import { usePaginado } from '@/lib/use-paginado';

/** Los productos más recientes (`orden=recientes`): la primera página y un enlace al catálogo. */
export function RecienLlegados() {
  const lista = usePaginado(
    (cursor) => buscarProductos({ orden: 'recientes', after: cursor }),
    'recientes',
  );
  const primeros = { ...lista, items: lista.items.slice(0, 8), hayMas: false };
  return (
    <section aria-labelledby="titulo-recientes" className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <h2 id="titulo-recientes" className="titulo-ambar text-2xl font-extrabold">
          Recién llegados
        </h2>
        <Link
          href="/catalogo?orden=recientes"
          className="text-sm font-bold text-primario hover:underline"
        >
          Ver más
        </Link>
      </div>
      <GrillaProductos lista={primeros} etiqueta="Nuevo" vacio="Todavía no hay productos." />
    </section>
  );
}
