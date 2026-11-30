import type { CategoriaPublica } from '@mercado/shared';

/** Filtro por categoría: una fila de botones que se desliza dentro de su contenedor (la página no se desborda). */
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
    `inline-flex h-11 shrink-0 items-center rounded-control border px-4 text-sm transition-colors ${
      activo
        ? 'border-primario bg-primario font-semibold text-white'
        : 'border-borde bg-background hover:bg-superficie'
    }`;
  return (
    <div
      role="group"
      aria-label="Filtrar por categoría"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:thin]"
    >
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
