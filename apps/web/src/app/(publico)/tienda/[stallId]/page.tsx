'use client';

import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';
import { Buscador } from '@/components/marketplace/buscador';
import { FiltroCategorias } from '@/components/marketplace/filtro-categorias';
import { ListaProductos } from '@/components/marketplace/lista-productos';
import { Alerta, CargandoPagina, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import {
  listarCategoriasPublicas,
  listarProductosDeTienda,
  verTiendaPublica,
} from '@/lib/marketplace/api';
import { useCarga } from '@/lib/use-carga';

/** Tienda pública (FR-002): sus productos con filtro por categoría y búsqueda por nombre. */
function Tienda() {
  const { stallId } = useParams<{ stallId: string }>();
  const tienda = useCarga(() => verTiendaPublica(stallId), `tienda-${stallId}`);
  const categorias = useCarga(listarCategoriasPublicas, 'categorias');
  const [categoria, setCategoria] = useState('');
  const [texto, setTexto] = useState('');

  if (tienda.cargando) return <CargandoPagina />;
  if (tienda.error || !tienda.datos) {
    return (
      <Pantalla titulo="Tienda no disponible">
        <Alerta tipo="info">Esta tienda no está disponible por ahora.</Alerta>
        <EnlaceBoton href="/catalogo">Ver el catálogo</EnlaceBoton>
      </Pantalla>
    );
  }
  const t = tienda.datos;
  return (
    <Pantalla titulo={t.name} descripcion={`${t.sectorName} · ${t.code}`} ancho="max-w-5xl">
      <div className="flex gap-3">
        <MiniaturaProducto url={t.imageUrl} alt={`Imagen de ${t.name}`} />
        {t.description && <p className="min-w-0 break-words">{t.description}</p>}
      </div>
      <Buscador etiqueta="Buscar en esta tienda" inicial={texto} alBuscar={setTexto} />
      {categorias.datos && categorias.datos.length > 0 && (
        <FiltroCategorias
          categorias={categorias.datos}
          seleccionada={categoria}
          alElegir={setCategoria}
        />
      )}
      <ListaProductos
        clave={`${stallId}|${categoria}|${texto}`}
        cargar={(cursor) =>
          listarProductosDeTienda(stallId, {
            categoryId: categoria || undefined,
            q: texto || undefined,
            after: cursor,
          })
        }
        vacio="Esta tienda no tiene productos con ese filtro."
      />
    </Pantalla>
  );
}

export default function Pagina() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <Tienda />
    </Suspense>
  );
}
