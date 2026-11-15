import { describe, expect, it } from 'vitest';
import { calcularSubtotalCentimos } from './subtotal.js';

describe('calcularSubtotalCentimos (research R6)', () => {
  it('FR-010 redondea la mitad hacia arriba: 350 × 0,25 kg = 88', () => {
    expect(calcularSubtotalCentimos(350, 250)).toBe(88);
  });
  it('FR-010 cantidades exactas no se alteran', () => {
    expect(calcularSubtotalCentimos(350, 1000)).toBe(350);
    expect(calcularSubtotalCentimos(120, 3000)).toBe(360);
    expect(calcularSubtotalCentimos(350, 1750)).toBe(613); // 612,5 → 613
  });
  it('FR-010 nunca baja de 1 céntimo', () => {
    expect(calcularSubtotalCentimos(1, 250)).toBe(1);
  });
  it('FR-027 no desborda con el precio y la cantidad máximos', () => {
    expect(calcularSubtotalCentimos(9_999_999, 100_000)).toBe(999_999_900);
  });
});
