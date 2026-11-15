import type { CategoriaPublica } from '@mercado/shared';

/** Filtro por categoría: botones que se acomodan en varias líneas (sin desplazamiento horizontal). */
export function FiltroCategorias({
  categorias,
  seleccionada,
  alElegir,
}: {
  categorias: CategoriaPublica[];
  seleccionada: string;
  alElegir: (categoryId: string) => void;
}) {
  const boton = (activo: boolean) =>
    `inline-flex h-11 items-center rounded-full border px-4 text-sm font-medium ${
      activo
        ? 'border-transparent bg-foreground text-background'
        : 'border-black/20 dark:border-white/25'
    }`;
  return (
    <div role="group" aria-label="Filtrar por categoría" className="flex flex-wrap gap-2">
      <button
        type="button"
        aria-pressed={seleccionada === ''}
        onClick={() => alElegir('')}
        className={boton(seleccionada === '')}
      >
        Todas
      </button>
      {categorias.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={seleccionada === c.id}
          onClick={() => alElegir(c.id)}
          className={boton(seleccionada === c.id)}
        >
          {c.name}
        </button>
      ))}
    </div>
  );
}
