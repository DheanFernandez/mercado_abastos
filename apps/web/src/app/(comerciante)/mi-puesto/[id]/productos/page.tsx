'use client';

import { EstadoPuesto, EstadoProducto, type ProductoResumen } from '@mercado/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';
import { Campo, Selector } from '@/components/form/campo';
import { Alerta, Boton, Cargando, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { listarCategorias, listarProductos } from '@/lib/catalogo/api';
import { formatoPrecio, formatoStock } from '@/lib/catalogo/precio';
import { esAccesoDenegado } from '@/lib/errores';
import { miPuesto } from '@/lib/market/api';
import { useCarga } from '@/lib/use-carga';

function InsigniaProducto({ estado }: { estado: ProductoResumen['status'] }) {
  const activo = estado === EstadoProducto.ACTIVO;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${
        activo
          ? 'border-green-600/40 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300'
          : 'border-black/15 bg-zinc-50 text-zinc-700 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-300'
      }`}
    >
      {activo ? 'Activo' : 'Inactivo'}
    </span>
  );
}

function FilaProducto({ puestoId, p }: { puestoId: string; p: ProductoResumen }) {
  return (
    <li>
      <Link
        href={`/mi-puesto/${encodeURIComponent(puestoId)}/productos/${encodeURIComponent(p.id)}`}
        className="flex items-center gap-3 rounded-xl border border-black/10 p-3 dark:border-white/15"
      >
        <MiniaturaProducto url={p.primaryImageUrl} alt={`Foto de ${p.name}`} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium break-words">{p.name}</span>
          <span className="text-sm break-words text-zinc-600 dark:text-zinc-400">
            {p.presentation} · {formatoPrecio(p.priceCents)}
          </span>
          <span className="text-sm">{formatoStock(p.stock, p.saleMode)}</span>
        </div>
        <InsigniaProducto estado={p.status} />
      </Link>
    </li>
  );
}

function Lista() {
  const { id } = useParams<{ id: string }>();
  const [texto, setTexto] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState('');
  const [categoria, setCategoria] = useState('');

  const puesto = useCarga(
    () =>
      miPuesto(id).catch((e: unknown) => {
        if (esAccesoDenegado(e)) return null;
        throw e;
      }),
    `puesto|${id}`,
  );
  const categorias = useCarga(listarCategorias, 'categorias');
  const productos = useCarga(
    () =>
      listarProductos(id, {
        status: (estado || undefined) as ProductoResumen['status'] | undefined,
        categoryId: categoria || undefined,
        q: busqueda,
      }),
    `productos|${id}|${estado}|${categoria}|${busqueda}`,
  );

  if (puesto.cargando) return <Cargando />;
  if (puesto.error) {
    return (
      <Pantalla titulo="Productos">
        <Alerta>{puesto.error}</Alerta>
        <Link href="/mi-puesto" className="underline">
          Volver a mis puestos
        </Link>
      </Pantalla>
    );
  }
  if (!puesto.datos) {
    return (
      <Pantalla
        titulo="No tienes acceso a este puesto"
        descripcion="Solo puedes ver y editar los puestos asociados a tu cuenta."
      >
        <EnlaceBoton href="/mi-puesto">Ir a mis puestos</EnlaceBoton>
      </Pantalla>
    );
  }

  const activo = puesto.datos.status === EstadoPuesto.ACTIVO;
  const filtrando = estado !== '' || categoria !== '' || busqueda !== '';
  return (
    <Pantalla titulo="Productos" descripcion={`${puesto.datos.store.name} · ${puesto.datos.code}`}>
      <Link href={`/mi-puesto/${encodeURIComponent(id)}`} className="text-sm underline">
        Volver a mi tienda
      </Link>
      {!activo && (
        <Alerta tipo="info">
          El puesto no está activo: puedes ver tus productos, pero no crearlos ni cambiarlos.
        </Alerta>
      )}
      {activo && (
        <EnlaceBoton
          href={`/mi-puesto/${encodeURIComponent(id)}/productos/nuevo`}
          variante="primario"
        >
          Nuevo producto
        </EnlaceBoton>
      )}

      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setBusqueda(texto.trim());
        }}
        className="flex flex-col gap-3"
      >
        <Campo
          etiqueta="Buscar por nombre"
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={80}
        />
        <div className="grid grid-cols-2 gap-3">
          <Selector
            etiqueta="Estado"
            value={estado}
            onChange={(e) => setEstado(e.target.value)}
            opciones={[
              { valor: '', texto: 'Todos' },
              { valor: EstadoProducto.ACTIVO, texto: 'Activos' },
              { valor: EstadoProducto.INACTIVO, texto: 'Inactivos' },
            ]}
          />
          <Selector
            etiqueta="Categoría"
            value={categoria}
            onChange={(e) => setCategoria(e.target.value)}
            opciones={[
              { valor: '', texto: 'Todas' },
              ...(categorias.datos ?? []).map((c) => ({ valor: c.id, texto: c.name })),
            ]}
          />
        </div>
        <Boton type="submit" variante="secundario">
          Buscar
        </Boton>
      </form>

      {productos.error && <Alerta>{productos.error}</Alerta>}
      {productos.cargando && !productos.datos && <Cargando />}
      {productos.datos && productos.datos.length === 0 && (
        <Alerta tipo="info">
          {filtrando
            ? 'Ningún producto coincide con los filtros.'
            : 'Aún no tienes productos en este puesto.'}
        </Alerta>
      )}
      {productos.datos && productos.datos.length > 0 && (
        <ul className="flex flex-col gap-3">
          {productos.datos.map((p) => (
            <FilaProducto key={p.id} puestoId={id} p={p} />
          ))}
        </ul>
      )}
    </Pantalla>
  );
}

export default function PaginaProductos() {
  return (
    <Suspense fallback={<Cargando />}>
      <Lista />
    </Suspense>
  );
}
