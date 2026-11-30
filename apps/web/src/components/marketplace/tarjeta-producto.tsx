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

/**
 * Un producto en la cuadrícula: foto, nombre, puesto, precio, disponibilidad y "Agregar" (la cantidad mínima).
 * Toda la tarjeta lleva al detalle (enlace extendido sobre el nombre); "Agregar" queda por encima.
 */
export function TarjetaProducto({
  producto,
  mostrarTienda = false,
  enlazarTienda = true,
}: {
  producto: ProductoPublicoResumen;
  mostrarTienda?: boolean;
  /** En la portada el puesto va como texto: la tarjeta entera ya es un enlace al producto. */
  enlazarTienda?: boolean;
}) {
  const { carrito, agregar } = useCarrito();
  const [error, setError] = useState<string | null>(null);
  const enCarrito = carrito.lineas.find((l) => l.productId === producto.id);

  const alAgregar = () => {
    const resultado = agregar(lineaDeProducto(producto, minimoDe(producto.saleMode)));
    setError(resultado.ok ? null : resultado.error);
  };

  return (
    <li className="relative flex flex-col gap-3 rounded-tarjeta border border-borde border-t-[3px] border-t-verde bg-background p-3 shadow-tarjeta transition-colors hover:border-primario">
      <MiniaturaProducto url={producto.imageUrl} alt={`Foto de ${producto.name}`} tamano="grande" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link
          href={`/producto/${producto.id}`}
          className="font-semibold break-words after:absolute after:inset-0 after:rounded-tarjeta"
        >
          {producto.name}
        </Link>
        {mostrarTienda &&
          (enlazarTienda ? (
            <Link
              href={`/tienda/${producto.store.stallId}`}
              className="relative z-[1] w-fit max-w-full text-sm break-words text-secundario underline"
            >
              {producto.store.name}
            </Link>
          ) : (
            <span className="text-sm break-words text-secundario">{producto.store.name}</span>
          ))}
        <p className="text-sm break-words text-secundario">
          <span className="text-base font-semibold text-texto">
            {formatoPrecio(producto.priceCents)}
          </span>
          {producto.saleMode === 'POR_KILO' ? ' por kg' : ' por unidad'} · {producto.presentation}
        </p>
        <div>
          <Disponibilidad disponible={producto.available} />
        </div>
      </div>
      {producto.available && (
        <Boton
          variante="secundario"
          className="relative z-[1] w-full"
          onClick={alAgregar}
          aria-label={`Agregar ${producto.name} al carrito`}
        >
          Agregar
        </Boton>
      )}
      {enCarrito && (
        <p role="status" className="text-sm text-exito">
          En tu carrito: {formatoCantidad(enCarrito.cantidadMilesimas, enCarrito.modoVenta)}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </li>
  );
}
