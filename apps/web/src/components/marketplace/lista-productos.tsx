'use client';

import type { PaginaProductos } from '@mercado/shared';
import { Alerta, Boton, Cargando, EstadoVacio } from '@/components/ui/ui';
import { usePaginado } from '@/lib/use-paginado';
import { TarjetaProducto } from './tarjeta-producto';

/** Productos públicos con "Cargar más" por cursor. Reinicia cuando cambia `clave`. */
export function ListaProductos({
  cargar,
  clave,
  mostrarTienda = false,
  enlazarTienda = true,
  vacio = 'No encontramos productos con ese filtro.',
}: {
  cargar: (cursor?: string) => Promise<PaginaProductos>;
  clave: string;
  mostrarTienda?: boolean;
  enlazarTienda?: boolean;
  vacio?: string;
}) {
  const lista = usePaginado(cargar, clave);
  if (lista.cargando) return <Cargando />;
  return (
    <div className="flex flex-col gap-3">
      {lista.error && <Alerta>{lista.error}</Alerta>}
      {!lista.error && lista.items.length === 0 && <EstadoVacio titulo={vacio} />}
      {lista.items.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {lista.items.map((p) => (
            <TarjetaProducto
              key={p.id}
              producto={p}
              mostrarTienda={mostrarTienda}
              enlazarTienda={enlazarTienda}
            />
          ))}
        </ul>
      )}
      {lista.hayMas && (
        <Boton
          variante="secundario"
          cargando={lista.cargandoMas}
          textoCargando="Cargando…"
          onClick={lista.cargarMas}
        >
          Cargar más
        </Boton>
      )}
    </div>
  );
}
