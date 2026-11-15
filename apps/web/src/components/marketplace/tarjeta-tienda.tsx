import type { TiendaPublica } from '@mercado/shared';
import Link from 'next/link';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';

/** Una tienda en el listado de la portada. */
export function TarjetaTienda({ tienda }: { tienda: TiendaPublica }) {
  return (
    <Link
      href={`/tienda/${tienda.stallId}`}
      className="flex items-center gap-3 rounded-xl border border-black/10 p-3 dark:border-white/15"
    >
      <MiniaturaProducto url={tienda.imageUrl} alt={`Imagen de ${tienda.name}`} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium break-words">{tienda.name}</span>
        <span className="text-sm break-words text-zinc-600 dark:text-zinc-400">
          {tienda.sectorName} · {tienda.code}
        </span>
        {tienda.description && (
          <span className="line-clamp-2 text-sm break-words">{tienda.description}</span>
        )}
      </span>
    </Link>
  );
}
