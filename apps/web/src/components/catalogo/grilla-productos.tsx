'use client';

import type { ProductoPublicoResumen } from '@mercado/shared';
import { Alerta, Boton, Cargando, EstadoVacio } from '@/components/ui/ui';
import { TarjetaProducto } from './tarjeta-producto';

export interface ListaProductosPaginada {
  items: ProductoPublicoResumen[];
  error: string | null;
  cargando: boolean;
  cargandoMas: boolean;
  hayMas: boolean;
  cargarMas: () => void;
}

/** Productos en 2/3/4 columnas con esqueletos, vacío, error y "Cargar más" (sin repetidos). */
export function GrillaProductos({
  lista,
  vacio = 'No encontramos productos con ese filtro.',
  mostrarTienda = true,
  etiqueta,
}: {
  lista: ListaProductosPaginada;
  vacio?: string;
  mostrarTienda?: boolean;
  etiqueta?: string;
}) {
  if (lista.cargando) return <Cargando filas={4} />;
  return (
    <div className="flex flex-col gap-4">
      {lista.error && <Alerta>{lista.error}</Alerta>}
      {!lista.error && lista.items.length === 0 && <EstadoVacio titulo={vacio} />}
      {lista.items.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {lista.items.map((p) => (
            <TarjetaProducto
              key={p.id}
              producto={p}
              mostrarTienda={mostrarTienda}
              etiqueta={etiqueta}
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
