import { describe, expect, it } from 'vitest';
import { normalizarNombreCategoria, slugificar } from './slug.js';

describe('FR-022 slug y nombre de categoría', () => {
  it('slugificar quita tildes, símbolos y espacios', () => {
    expect(slugificar('Frutas')).toBe('frutas');
    expect(slugificar('Frutas y verduras')).toBe('frutas-y-verduras');
    expect(slugificar('Lácteos & Quesos')).toBe('lacteos-quesos');
    expect(slugificar('  Ñandú  ')).toBe('nandu');
  });
  it('siempre produce un slug válido (2–60, sin guiones en los extremos)', () => {
    for (const nombre of ['!!', 'A', '---', 'x'.repeat(100), 'ab', '  ']) {
      const s = slugificar(nombre);
      expect(s, nombre).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(s.length).toBeGreaterThanOrEqual(2);
      expect(s.length).toBeLessThanOrEqual(60);
    }
  });
  it('normalizarNombreCategoria: mayúscula inicial, resto en minúscula, espacios colapsados', () => {
    expect(normalizarNombreCategoria('verduras')).toBe('Verduras');
    expect(normalizarNombreCategoria('VERDURAS FRESCAS')).toBe('Verduras frescas');
    expect(normalizarNombreCategoria('  lácteos   y  quesos ')).toBe('Lácteos y quesos');
    expect(normalizarNombreCategoria('éxito')).toBe('Éxito');
  });
});
