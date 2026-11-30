'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { inicioDe } from '@/components/acceso';
import { Buscador } from '@/components/marketplace/buscador';
import { FiltroCategorias } from '@/components/marketplace/filtro-categorias';
import { ListaProductos } from '@/components/marketplace/lista-productos';
import { TarjetaTienda } from '@/components/marketplace/tarjeta-tienda';
import { Alerta, Cargando, EstadoVacio } from '@/components/ui/ui';
import { useAuth } from '@/lib/auth/use-auth';
import { buscarProductos, listarCategoriasPublicas, listarTiendas } from '@/lib/marketplace/api';
import { useCarga } from '@/lib/use-carga';

/** Portada: buscador, categorías, productos y tiendas del mercado (FR-001, FR-003). Pública. */
export default function Inicio() {
  const { sesion } = useAuth();
  const router = useRouter();
  const [categoria, setCategoria] = useState('');
  const tiendas = useCarga(listarTiendas, 'tiendas');
  const categorias = useCarga(listarCategoriasPublicas, 'categorias');

  return (
    <main className="flex flex-1 flex-col">
      <section className="bg-superficie">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-8 sm:py-12">
          <div className="flex max-w-xl flex-col gap-2">
            <h1 className="text-3xl leading-tight font-semibold tracking-tight">
              Todo el mercado en un solo carrito
            </h1>
            <p className="text-secundario">
              Compra en varios puestos y recibe tu pedido en un solo viaje.
            </p>
            {sesion.estado === 'autenticado' && (
              <p className="text-sm">
                Hola, {sesion.usuario.name}.{' '}
                <Link
                  href={inicioDe(sesion.usuario.role)}
                  className="font-semibold text-primario underline"
                >
                  Continuar
                </Link>
              </p>
            )}
          </div>
          <div className="max-w-xl">
            <Buscador
              etiqueta="Buscar productos en todo el mercado"
              alBuscar={(q) => router.push(q ? `/buscar?q=${encodeURIComponent(q)}` : '/buscar')}
            />
          </div>
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-8">
        <section aria-labelledby="titulo-productos" className="flex flex-col gap-4">
          <h2 id="titulo-productos" className="text-lg font-semibold">
            Productos
          </h2>
          {categorias.datos && categorias.datos.length > 0 && (
            <FiltroCategorias
              categorias={categorias.datos}
              seleccionada={categoria}
              alElegir={setCategoria}
            />
          )}
          <ListaProductos
            clave={`inicio|${categoria}`}
            mostrarTienda
            enlazarTienda={false}
            vacio="Todavía no hay productos en esta categoría."
            cargar={(cursor) =>
              buscarProductos({ categoryId: categoria || undefined, after: cursor })
            }
          />
        </section>

        <section aria-labelledby="titulo-tiendas" className="flex flex-col gap-4">
          <h2 id="titulo-tiendas" className="text-lg font-semibold">
            Tiendas
          </h2>
          {tiendas.cargando && <Cargando />}
          {tiendas.error && <Alerta>{tiendas.error}</Alerta>}
          {tiendas.datos && tiendas.datos.length === 0 && (
            <EstadoVacio titulo="Todavía no hay tiendas abiertas">
              Vuelve en un momento: los puestos abren según su horario.
            </EstadoVacio>
          )}
          {tiendas.datos && tiendas.datos.length > 0 && (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tiendas.datos.map((t) => (
                <li key={t.stallId}>
                  <TarjetaTienda tienda={t} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
