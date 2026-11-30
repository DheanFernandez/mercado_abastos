'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Buscador } from '@/components/marketplace/buscador';
import { FiltroCategorias } from '@/components/marketplace/filtro-categorias';
import { ListaProductos } from '@/components/marketplace/lista-productos';
import { CargandoPagina, Pantalla } from '@/components/ui/ui';
import { buscarProductos, listarCategoriasPublicas } from '@/lib/marketplace/api';
import { useCarga } from '@/lib/use-carga';

function Busqueda() {
  const router = useRouter();
  const parametros = useSearchParams();
  const q = parametros.get('q') ?? '';
  const categoria = parametros.get('categoryId') ?? '';
  const categorias = useCarga(listarCategoriasPublicas, 'categorias');

  const ir = (nuevaQ: string, nuevaCategoria: string) => {
    const params = new URLSearchParams();
    if (nuevaQ) params.set('q', nuevaQ);
    if (nuevaCategoria) params.set('categoryId', nuevaCategoria);
    const texto = params.toString();
    router.replace(texto ? `/buscar?${texto}` : '/buscar');
  };

  return (
    <Pantalla
      titulo="Buscar productos"
      descripcion="En todas las tiendas del mercado."
      ancho="max-w-5xl"
    >
      <Buscador key={q} inicial={q} alBuscar={(texto) => ir(texto, categoria)} />
      {categorias.datos && categorias.datos.length > 0 && (
        <FiltroCategorias
          categorias={categorias.datos}
          seleccionada={categoria}
          alElegir={(id) => ir(q, id)}
        />
      )}
      <ListaProductos
        clave={`${q}|${categoria}`}
        mostrarTienda
        cargar={(cursor) =>
          buscarProductos({ q: q || undefined, categoryId: categoria || undefined, after: cursor })
        }
      />
    </Pantalla>
  );
}

export default function PaginaBuscar() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <Busqueda />
    </Suspense>
  );
}
