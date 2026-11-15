'use client';

import { subtotalLinea, type LineaCarrito } from '@mercado/shared';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';
import { SelectorCantidad } from '@/components/marketplace/selector-cantidad';
import { Boton } from '@/components/ui/ui';
import { formatoPrecio } from '@/lib/catalogo/precio';

/** Qué pasa con la línea según el servidor; el texto del aviso lo arma la pantalla del carrito. */
export interface AvisoLinea {
  tipo: 'error' | 'info';
  texto: string;
}

/** Una línea del carrito: producto, precio, cantidad con −/+, subtotal y "Quitar". */
export function FilaCarrito({
  linea,
  aviso,
  alCambiar,
  alQuitar,
}: {
  linea: LineaCarrito;
  aviso?: AvisoLinea;
  alCambiar: (milesimas: number) => void;
  alQuitar: () => void;
}) {
  const conError = aviso?.tipo === 'error';
  return (
    <li
      data-producto={linea.productId}
      data-afectado={conError ? 'true' : undefined}
      className={`flex flex-col gap-2 rounded-xl border p-3 ${
        conError
          ? 'border-red-600 bg-red-50 dark:bg-red-950/30'
          : 'border-black/10 dark:border-white/15'
      }`}
    >
      <div className="flex gap-3">
        <MiniaturaProducto url={linea.imagenUrl} alt={`Foto de ${linea.nombre}`} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium break-words">{linea.nombre}</span>
          <span className="text-sm break-words text-zinc-600 dark:text-zinc-400">
            {formatoPrecio(linea.precioCentimos)}
            {linea.modoVenta === 'POR_KILO' ? ' por kg' : ' por unidad'} · {linea.presentacion}
          </span>
        </div>
      </div>
      {aviso && (
        <p
          role={conError ? 'alert' : 'status'}
          className={`text-sm font-medium ${
            conError ? 'text-red-800 dark:text-red-300' : 'text-amber-900 dark:text-amber-300'
          }`}
        >
          {aviso.texto}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SelectorCantidad
          nombre={linea.nombre}
          modo={linea.modoVenta}
          valor={linea.cantidadMilesimas}
          alCambiar={alCambiar}
        />
        <span className="font-medium tabular-nums">{formatoPrecio(subtotalLinea(linea))}</span>
      </div>
      <Boton
        variante="secundario"
        onClick={alQuitar}
        aria-label={`Quitar ${linea.nombre} del carrito`}
        className="self-start"
      >
        Quitar
      </Boton>
    </li>
  );
}
