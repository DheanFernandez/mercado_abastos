import type { TiendaPublica } from '@mercado/shared';
import Link from 'next/link';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';

/** Una tienda en el listado de la portada. */
export function TarjetaTienda({ tienda }: { tienda: TiendaPublica }) {
  return (
    <Link
      href={`/tienda/${tienda.stallId}`}
      className="flex items-center gap-3 rounded-tarjeta border border-borde border-t-[3px] border-t-naranja bg-background p-3 shadow-tarjeta transition-colors hover:border-primario"
    >
      <MiniaturaProducto url={tienda.imageUrl} alt={`Imagen de ${tienda.name}`} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold break-words">{tienda.name}</span>
        <span className="text-sm break-words text-secundario">
          {tienda.sectorName} · {tienda.code}
        </span>
        {tienda.description && (
          <span className="line-clamp-2 text-sm break-words text-texto">{tienda.description}</span>
        )}
      </span>
    </Link>
  );
}
