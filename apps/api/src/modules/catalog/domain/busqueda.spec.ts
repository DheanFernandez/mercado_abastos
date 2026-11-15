import { describe, expect, it } from 'vitest';
import { prepararBusqueda } from './busqueda.js';

describe('prepararBusqueda', () => {
  it('FR-002 recorta y junta espacios', () => {
    expect(prepararBusqueda('  plátano   de   seda ')).toBe('plátano de seda');
  });
  it('FR-002 sin texto no hay búsqueda', () => {
    expect(prepararBusqueda(undefined)).toBeNull();
    expect(prepararBusqueda('')).toBeNull();
    expect(prepararBusqueda('   ')).toBeNull();
  });
  it('FR-002 escapa la barra, % y _ para que se traten como texto', () => {
    expect(prepararBusqueda('100%')).toBe('100\\%');
    expect(prepararBusqueda('a_b')).toBe('a\\_b');
    expect(prepararBusqueda('a\\b')).toBe('a\\\\b');
  });
  it('FR-002 conserva tildes y mayúsculas (las normaliza PostgreSQL)', () => {
    expect(prepararBusqueda('PLÁTANO')).toBe('PLÁTANO');
  });
});
