import type { CategoriaPublica } from '@mercado/shared';
import { fondoCategoria } from '@/lib/categoria-estilo';
import { IconoCategoria } from '@/components/ui/icono-categoria';
import { ImagenConFallback } from '@/components/ui/imagen-con-fallback';

/**
 * Categorías del catálogo: columna fija a la izquierda en escritorio y fila de chips deslizable en móvil.
 * `seleccionada` es el slug ('' = todas).
 */
export function FiltroCategoriasLateral({
  categorias,
  seleccionada,
  alElegir,
}: {
  categorias: CategoriaPublica[];
  seleccionada: string;
  alElegir: (slug: string) => void;
}) {
  const item = (activo: boolean) =>
    `flex shrink-0 items-center gap-2 rounded-pildora border text-left px-3 py-1.5 text-sm font-bold transition-colors lg:w-full lg:rounded-control lg:py-2 ${
      activo
        ? 'border-primario bg-primario text-white'
        : 'border-borde bg-background text-texto hover:bg-superficie'
    }`;
  return (
    <nav
      aria-label="Categorías"
      data-testid="filtro-categorias"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:sticky lg:top-20 lg:mx-0 lg:flex-col lg:self-start lg:overflow-visible lg:rounded-tarjeta lg:border lg:border-borde lg:bg-background lg:p-3 lg:shadow-sm"
    >
      <button
        type="button"
        aria-pressed={seleccionada === ''}
        onClick={() => alElegir('')}
        className={item(seleccionada === '')}
      >
        Todas
      </button>
      {categorias.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={seleccionada === c.slug}
          onClick={() => alElegir(c.slug)}
          className={item(seleccionada === c.slug)}
        >
          {c.imageUrl && (
            <ImagenConFallback
              src={c.imageUrl}
              alt=""
              fondo={fondoCategoria(c.slug)}
              icono={<IconoCategoria slug={c.slug} />}
              inicial={c.name}
              className="hidden size-7 shrink-0 rounded-pildora text-xs lg:flex"
            />
          )}
          {c.name}
        </button>
      ))}
    </nav>
  );
}
