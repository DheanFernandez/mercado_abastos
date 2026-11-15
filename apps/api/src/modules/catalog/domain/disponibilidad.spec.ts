import { describe, expect, it } from 'vitest';
import { estaDisponible } from './disponibilidad.js';

describe('estaDisponible (FR-004)', () => {
  it('FR-004 por unidad: Disponible desde 1 unidad', () => {
    expect(estaDisponible('POR_UNIDAD', 1000)).toBe(true);
    expect(estaDisponible('POR_UNIDAD', 12000)).toBe(true);
    expect(estaDisponible('POR_UNIDAD', 0)).toBe(false);
  });
  it('FR-004 por kilo: Disponible desde 0,25 kg; con 0,1 kg figura Agotado', () => {
    expect(estaDisponible('POR_KILO', 250)).toBe(true);
    expect(estaDisponible('POR_KILO', 249)).toBe(false);
    expect(estaDisponible('POR_KILO', 100)).toBe(false);
    expect(estaDisponible('POR_KILO', 0)).toBe(false);
  });
});
