// Color pastel por categoría (tokens `--color-cat-<slug>` de globals.css); sin token, el primario claro.
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function fondoCategoria(slug: string | null | undefined): string {
  return slug && SLUG.test(slug)
    ? `var(--color-cat-${slug}, var(--color-primario-claro))`
    : 'var(--color-primario-claro)';
}
