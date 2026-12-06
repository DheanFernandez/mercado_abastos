import Link from 'next/link';
import type { ReactNode } from 'react';
import { IconoPuesto } from '@/components/ui/iconos';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { etiquetaPuesto } from '@/lib/nombre-puesto';

/**
 * Los productos de un puesto: "Puesto <código> · <nombre>", cuántos productos lleva y el subtotal del puesto. El
 * subtotal es el de la cotización del servidor; `null` mientras se calcula o sin sesión (entonces no se muestra).
 */
export function TarjetaPuesto({
  puesto,
  cantidadProductos,
  subtotalCentimos,
  children,
}: {
  puesto: { stallId: string; code: string; name: string };
  cantidadProductos: number;
  subtotalCentimos: number | null;
  children: ReactNode;
}) {
  const titulo = etiquetaPuesto(puesto);
  return (
    <section
      aria-label={titulo}
      data-testid="tarjeta-puesto"
      className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-background p-4 shadow-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <Link
            href={`/tienda/${puesto.stallId}`}
            className="inline-flex items-center gap-2 font-extrabold break-words underline-offset-2 hover:underline"
          >
            <IconoPuesto width={18} height={18} className="shrink-0 text-primario" />
            {titulo}
          </Link>
          <span className="text-sm text-secundario">
            {cantidadProductos} {cantidadProductos === 1 ? 'producto' : 'productos'}
          </span>
        </div>
        {subtotalCentimos !== null && (
          <span className="font-extrabold tabular-nums" data-testid="subtotal-puesto">
            {formatoPrecio(subtotalCentimos)}
          </span>
        )}
      </header>
      <ul className="flex flex-col gap-3">{children}</ul>
    </section>
  );
}
