import { describe, expect, it } from 'vitest';
import { formatearFecha, formatearMoneda, nombrePuesto } from './index.js';

describe('formatearMoneda (FR-001)', () => {
  it('muestra "S/ 9.50" con dos decimales', () => {
    expect(formatearMoneda(950)).toBe('S/ 9.50');
    expect(formatearMoneda(500)).toBe('S/ 5.00');
    expect(formatearMoneda(5)).toBe('S/ 0.05');
  });
  it('cero y miles', () => {
    expect(formatearMoneda(0)).toBe('S/ 0.00');
    expect(formatearMoneda(123_456)).toBe('S/ 1,234.56');
    expect(formatearMoneda(100_000_000)).toBe('S/ 1,000,000.00');
  });
  it('redondea un valor no entero al céntimo y admite negativos', () => {
    expect(formatearMoneda(950.4)).toBe('S/ 9.50');
    expect(formatearMoneda(950.5)).toBe('S/ 9.51');
    expect(formatearMoneda(-250)).toBe('-S/ 2.50');
  });
});

describe('formatearFecha (FR-002)', () => {
  // Lima es UTC−5 todo el año (sin horario de verano).
  it('"4 dic. 2026, 5:12 p. m." para las 22:12 UTC', () => {
    expect(formatearFecha('2026-12-04T22:12:00Z')).toBe('4 dic. 2026, 5:12 p. m.');
  });
  it('medianoche de Lima es 12:00 a. m. y el mediodía 12:00 p. m.', () => {
    expect(formatearFecha('2026-12-05T05:00:00Z')).toBe('5 dic. 2026, 12:00 a. m.');
    expect(formatearFecha('2026-12-05T17:00:00Z')).toBe('5 dic. 2026, 12:00 p. m.');
  });
  it('el minuto lleva cero a la izquierda y la hora no', () => {
    expect(formatearFecha('2026-12-04T14:05:00Z')).toBe('4 dic. 2026, 9:05 a. m.');
  });
  it('cruza el fin de año con la hora de Lima', () => {
    expect(formatearFecha('2027-01-01T04:59:00Z')).toBe('31 dic. 2026, 11:59 p. m.');
    expect(formatearFecha('2027-01-01T05:00:00Z')).toBe('1 ene. 2027, 12:00 a. m.');
  });
  it('una fecha inválida no lanza', () => {
    expect(formatearFecha('no es fecha')).toBe('');
  });
});

describe('nombrePuesto (FR-013)', () => {
  it('usa el nombre comercial', () => {
    expect(nombrePuesto({ code: 'FRU-01', name: 'Frutas Doña Rosa' })).toBe('Frutas Doña Rosa');
  });
  it('"Puesto <código>" si el nombre falta, está vacío o es igual al código', () => {
    expect(nombrePuesto({ code: 'FRU-01' })).toBe('Puesto FRU-01');
    expect(nombrePuesto({ code: 'FRU-01', name: '  ' })).toBe('Puesto FRU-01');
    expect(nombrePuesto({ code: 'FRU-01', name: 'fru-01' })).toBe('Puesto FRU-01');
    expect(nombrePuesto({ code: 'FRU-01', name: null })).toBe('Puesto FRU-01');
  });
});
