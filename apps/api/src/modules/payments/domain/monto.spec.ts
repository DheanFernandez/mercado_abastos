import {
  calcularComision,
  calcularLiquidacion,
  calcularTotal,
  centimosAMonto,
  montoACentimos,
} from './monto.js';

describe('monto', () => {
  it('FR-002 convierte céntimos y decimales sin errores de coma flotante', () => {
    expect(centimosAMonto(3500)).toBe(35);
    expect(centimosAMonto(1)).toBe(0.01);
    expect(montoACentimos(35.1)).toBe(3510);
    expect(montoACentimos(0.29)).toBe(29);
    for (let c = 0; c < 2000; c += 7) expect(montoACentimos(centimosAMonto(c))).toBe(c);
  });

  it('FR-002 el total es Σ subtotales + envío', () => {
    expect(calcularTotal([1200, 2300], 500)).toBe(4000);
    expect(calcularTotal([], 500)).toBe(500);
  });

  it('FR-004 comisión y liquidación: subtotal − comisión, con redondeo al céntimo', () => {
    expect(calcularComision(10_000, 0)).toBe(0);
    expect(calcularLiquidacion(10_000, 0)).toBe(10_000);
    expect(calcularComision(10_000, 2.5)).toBe(250);
    expect(calcularLiquidacion(10_000, 2.5)).toBe(9750);
    expect(calcularComision(333, 10)).toBe(33);
    expect(calcularComision(335, 10)).toBe(34);
    expect(calcularLiquidacion(335, 100)).toBe(0);
  });
});
