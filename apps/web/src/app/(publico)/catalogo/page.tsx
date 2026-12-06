'use client';

import { Suspense } from 'react';
import { BarraOrden } from '@/components/catalogo/barra-orden';
import { FiltroCategoriasLateral } from '@/components/catalogo/filtro-categorias-lateral';
import { GrillaProductos } from '@/components/catalogo/grilla-productos';
import { Buscador } from '@/components/marketplace/buscador';
import { CargandoPagina } from '@/components/ui/ui';
import { useCatalogo } from '@/lib/catalogo/use-catalogo';
import { buscarProductos, listarCategoriasPublicas } from '@/lib/marketplace/api';
import { useCarga } from '@/lib/use-carga';
import { usePaginado } from '@/lib/use-paginado';

function Catalogo() {
  const { filtros, cambiar } = useCatalogo();
  const categorias = useCarga(listarCategoriasPublicas, 'categorias');
  const lista = usePaginado(
    (cursor) =>
      buscarProductos({
        q: filtros.q || undefined,
        categoria: filtros.categoria || undefined,
        orden: filtros.orden,
        after: cursor,
      }),
    `${filtros.q}|${filtros.categoria}|${filtros.orden}`,
  );
  const actual = categorias.datos?.find((c) => c.slug === filtros.categoria);
  const titulo = filtros.q
    ? `Resultados para «${filtros.q}»`
    : (actual?.name ?? 'Todos los productos');

  return (
    <main className="flex flex-1 flex-col">
      <section className="bg-gradient-to-b from-primario-claro to-superficie">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8">
          <h1 className="scroll-mt-20 text-3xl font-extrabold tracking-tight">
            Catálogo de productos
          </h1>
          <div className="max-w-xl">
            <Buscador
              key={filtros.q}
              etiqueta="Busca papa, palta, queso, quinua…"
              inicial={filtros.q}
              alBuscar={(q) => cambiar({ q })}
            />
          </div>
        </div>
      </section>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 lg:grid lg:grid-cols-[14rem_1fr]">
        {categorias.datos && categorias.datos.length > 0 && (
          <FiltroCategoriasLateral
            categorias={categorias.datos}
            seleccionada={filtros.categoria}
            alElegir={(categoria) => cambiar({ categoria })}
          />
        )}
        <section aria-label="Productos" className="flex min-w-0 flex-col gap-4">
          <BarraOrden
            titulo={titulo}
            total={lista.cargando ? null : lista.total}
            orden={filtros.orden}
            alCambiar={(orden) => cambiar({ orden })}
          />
          <GrillaProductos lista={lista} />
        </section>
      </div>
    </main>
  );
}

export default function PaginaCatalogo() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <Catalogo />
    </Suspense>
  );
}
