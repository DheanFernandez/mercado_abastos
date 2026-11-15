'use client';

import type { LineaCarrito, ProductoPublicoResumen } from '@mercado/shared';
import Link from 'next/link';
import { useState } from 'react';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';
import { Boton } from '@/components/ui/ui';
import { formatoCantidad, minimoDe } from '@/lib/carrito/cantidad';
import { useCarrito } from '@/lib/carrito/use-carrito';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { Disponibilidad } from './disponibilidad';

/** Datos del carrito a partir de un producto público (el precio es solo de referencia, FR-010). */
export function lineaDeProducto(
  producto: ProductoPublicoResumen,
  cantidadMilesimas: number,
): LineaCarrito {
  return {
    productId: producto.id,
    stallId: producto.store.stallId,
    stallCode: producto.store.code,
    stallName: producto.store.name,
    nombre: producto.name,
    modoVenta: producto.saleMode,
    presentacion: producto.presentation,
    precioCentimos: producto.priceCents,
    cantidadMilesimas,
    imagenUrl: producto.imageUrl,
  };
}

/** Un producto en una lista: foto, nombre, precio, disponibilidad y "Agregar" (la cantidad mínima). */
export function TarjetaProducto({
  producto,
  mostrarTienda = false,
}: {
  producto: ProductoPublicoResumen;
  mostrarTienda?: boolean;
}) {
  const { carrito, agregar } = useCarrito();
  const [error, setError] = useState<string | null>(null);
  const enCarrito = carrito.lineas.find((l) => l.productId === producto.id);

  const alAgregar = () => {
    const resultado = agregar(lineaDeProducto(producto, minimoDe(producto.saleMode)));
    setError(resultado.ok ? null : resultado.error);
  };

  return (
    <li className="flex gap-3 rounded-xl border border-black/10 p-3 dark:border-white/15">
      <MiniaturaProducto url={producto.imageUrl} alt={`Foto de ${producto.name}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link href={`/producto/${producto.id}`} className="font-medium break-words underline">
          {producto.name}
        </Link>
        <span className="text-sm break-words text-zinc-600 dark:text-zinc-400">
          {formatoPrecio(producto.priceCents)}
          {producto.saleMode === 'POR_KILO' ? ' por kg' : ' por unidad'} · {producto.presentation}
        </span>
        {mostrarTienda && (
          <Link
            href={`/tienda/${producto.store.stallId}`}
            className="text-sm break-words text-zinc-600 underline dark:text-zinc-400"
          >
            {producto.store.name}
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Disponibilidad disponible={producto.available} />
          {producto.available && (
            <Boton
              variante="secundario"
              className="h-11"
              onClick={alAgregar}
              aria-label={`Agregar ${producto.name} al carrito`}
            >
              Agregar
            </Boton>
          )}
        </div>
        {enCarrito && (
          <p role="status" className="text-sm text-green-800 dark:text-green-300">
            En tu carrito: {formatoCantidad(enCarrito.cantidadMilesimas, enCarrito.modoVenta)}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}
