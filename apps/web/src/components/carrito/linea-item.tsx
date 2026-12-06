'use client';

import type { LineaCarrito } from '@mercado/shared';
import { SelectorCantidad } from '@/components/marketplace/selector-cantidad';
import { IconoPapelera } from '@/components/ui/iconos';
import { ImagenConFallback } from '@/components/ui/imagen-con-fallback';
import { PriceTag } from '@/components/ui/price-tag';

/** Qué pasa con la línea según el servidor; el texto del aviso lo arma la pantalla del carrito. */
export interface AvisoLinea {
  tipo: 'error' | 'info';
  texto: string;
}

/**
 * Un producto del carrito: imagen, nombre, precio unitario, cantidad con −/+ y "quitar". No muestra importes de
 * la línea: los subtotales por puesto y el total son los de la cotización del servidor.
 */
export function LineaItem({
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
      className={`flex flex-col gap-2 rounded-control border p-3 ${
        conError ? 'border-error bg-error-fondo' : 'border-borde'
      }`}
    >
      <div className="flex gap-3">
        <ImagenConFallback
          src={linea.imagenUrl}
          alt={`Foto de ${linea.nombre}`}
          inicial={linea.nombre}
          className="size-16 shrink-0 rounded-control"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-bold break-words">{linea.nombre}</span>
          <span className="text-sm break-words text-secundario">{linea.presentacion}</span>
          <PriceTag
            centimos={linea.precioCentimos}
            unidad={linea.modoVenta === 'POR_KILO' ? 'kg' : 'unidad'}
            className="text-sm"
          />
        </div>
        <button
          type="button"
          onClick={alQuitar}
          aria-label={`Quitar ${linea.nombre} del carrito`}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-secundario transition-colors hover:bg-superficie hover:text-error"
        >
          <IconoPapelera />
        </button>
      </div>
      {aviso && (
        <p
          role={conError ? 'alert' : 'status'}
          className={`text-sm font-semibold ${conError ? 'text-error' : 'text-pendiente'}`}
        >
          {aviso.texto}
        </p>
      )}
      <SelectorCantidad
        nombre={linea.nombre}
        modo={linea.modoVenta}
        valor={linea.cantidadMilesimas}
        alCambiar={alCambiar}
      />
    </li>
  );
}
