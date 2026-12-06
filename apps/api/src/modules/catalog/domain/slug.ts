// Slug y nombre de categoría (spec 011, FR-022). Funciones puras: sin NestJS, BD ni Redis.

/** "Frutas y verduras" → "frutas-y-verduras"; sin tildes ni símbolos. Siempre de 2 a 60 caracteres. */
export function slugificar(nombre: string): string {
  const base = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const seguro = base === '' ? 'categoria' : base.length < 2 ? `cat-${base}` : base;
  return seguro.slice(0, 60).replace(/-+$/g, '') || 'categoria';
}

/** Nombre con mayúscula inicial y el resto en minúscula ("verduras FRESCAS" → "Verduras frescas"). */
export function normalizarNombreCategoria(nombre: string): string {
  const limpio = nombre.trim().replace(/\s+/g, ' ');
  const [primero = '', ...resto] = [...limpio];
  return primero.toLocaleUpperCase('es') + resto.join('').toLocaleLowerCase('es');
}
