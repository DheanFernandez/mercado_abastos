'use client';

import type { LineaCarrito, ProductoPublicoResumen } from '@mercado/shared';
import { nombrePuesto } from '@mercado/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Disponibilidad } from '@/components/marketplace/disponibilidad';
import { Boton } from '@/components/ui/ui';
import { IconoPuesto } from '@/components/ui/iconos';
import { IconoCategoria } from '@/components/ui/icono-categoria';
import { ImagenConFallback } from '@/components/ui/imagen-con-fallback';
import { fondoCategoria } from '@/lib/categoria-estilo';
import { PriceTag } from '@/components/ui/price-tag';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { formatoCantidad, MAXIMO_MILESIMAS, minimoDe, pasoDe } from '@/lib/carrito/cantidad';
import { useCarrito } from '@/lib/carrito/use-carrito';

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
 * Un producto en la cuadrícula: foto 1:1, categoría, nombre, puesto, precio, disponibilidad y "Agregar".
 * Si ya está en el carrito, "Agregar" pasa a ser un control −/+. Toda la tarjeta lleva al detalle.
 */
export function TarjetaProducto({
  producto,
  mostrarTienda = false,
  enlazarTienda = true,
  etiqueta,
}: {
  producto: ProductoPublicoResumen;
  mostrarTienda?: boolean;
  /** En la portada el puesto va como texto: la tarjeta entera ya es un enlace al producto. */
  enlazarTienda?: boolean;
  /** Etiqueta destacada sobre la foto (p. ej. «Nuevo» en Recién llegados). */
  etiqueta?: string;
}) {
  const { carrito, agregar, cambiar, quitar } = useCarrito();
  const [error, setError] = useState<string | null>(null);
  const enCarrito = carrito.lineas.find((l) => l.productId === producto.id);
  const paso = pasoDe(producto.saleMode);
  const minimo = minimoDe(producto.saleMode);
  const nombreTienda = nombrePuesto(producto.store);
  const aMilesimas = (v: number) => Math.round(v * 1000);

  const alAgregar = () => {
    const resultado = agregar(lineaDeProducto(producto, minimo));
    setError(resultado.ok ? null : resultado.error);
  };
  const alCambiar = (valor: number) => {
    const milesimas = aMilesimas(valor);
    if (milesimas < minimo) {
      quitar(producto.id);
      setError(null);
      return;
    }
    const resultado = cambiar(producto.id, milesimas);
    setError(resultado.ok ? null : resultado.error);
  };

  return (
    <li
      data-testid="tarjeta-producto"
      className="relative flex flex-col gap-3 rounded-tarjeta border border-borde bg-background p-3 shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="relative">
        <ImagenConFallback
          src={producto.imageUrl}
          alt={`Foto de ${producto.name}`}
          fondo={fondoCategoria(producto.category.slug)}
          icono={<IconoCategoria slug={producto.category.slug} />}
          inicial={producto.name}
          className="aspect-square w-full rounded-control"
        />
        {etiqueta && (
          <span className="absolute top-2 left-2 rounded-pildora bg-ambar px-2.5 py-0.5 text-xs font-extrabold text-ambar-texto">
            {etiqueta}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="w-fit rounded-pildora bg-primario-claro px-2 py-0.5 text-xs font-bold text-primario-hover">
          {producto.category.name}
        </span>
        <Link
          href={`/producto/${producto.id}`}
          className="font-bold break-words after:absolute after:inset-0 after:rounded-tarjeta"
        >
          {producto.name}
        </Link>
        {mostrarTienda &&
          (enlazarTienda ? (
            <Link
              href={`/tienda/${producto.store.stallId}`}
              className="relative z-[1] inline-flex w-fit max-w-full items-center gap-1 text-sm break-words text-secundario underline"
            >
              <IconoPuesto width={14} height={14} />
              {`Puesto ${producto.store.code} · ${nombreTienda}`}
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 text-sm break-words text-secundario">
              <IconoPuesto width={14} height={14} />
              {`Puesto ${producto.store.code} · ${nombreTienda}`}
            </span>
          ))}
        <p className="text-sm text-secundario">
          <PriceTag
            centimos={producto.priceCents}
            unidad={producto.saleMode === 'POR_KILO' ? 'kg' : 'unidad'}
            className="text-lg text-texto"
          />
          <span className="block">{producto.presentation}</span>
        </p>
        <div>
          <Disponibilidad disponible={producto.available} />
        </div>
      </div>
      {producto.available &&
        (enCarrito ? (
          <div className="relative z-[1] flex flex-col items-center gap-1">
            <QuantityStepper
              valor={enCarrito.cantidadMilesimas / 1000}
              paso={paso / 1000}
              minimo={0}
              maximo={MAXIMO_MILESIMAS / 1000}
              etiqueta={`Cantidad de ${producto.name}`}
              unidad={producto.saleMode === 'POR_KILO' ? 'kg' : undefined}
              onChange={alCambiar}
            />
            <p role="status" className="text-sm text-exito">
              En tu carrito: {formatoCantidad(enCarrito.cantidadMilesimas, enCarrito.modoVenta)}
            </p>
          </div>
        ) : (
          <Boton
            variante="secundario"
            className="relative z-[1] w-full"
            onClick={alAgregar}
            aria-label={`Agregar ${producto.name} al carrito`}
          >
            Agregar
          </Boton>
        ))}
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </li>
  );
}
