import { describe, expect, it } from 'vitest';
import { motivoDeDevolucion, movimientoEsCoherente, stockDespues } from './movimiento.js';

describe('movimientos de inventario (RB-03)', () => {
  it('RB-03 el descuento resta y la devolución suma, en milésimas', () => {
    expect(stockDespues('DESCUENTO', 10_000, 250)).toBe(9_750);
    expect(stockDespues('DEVOLUCION', 9_750, 250)).toBe(10_000);
  });

  it('RB-03 el stock nunca queda negativo', () => {
    expect(() => stockDespues('DESCUENTO', 1_000, 1_001)).toThrow('negativo');
    expect(stockDespues('DESCUENTO', 1_000, 1_000)).toBe(0);
  });

  it('RB-03 rechaza cantidades no positivas o fraccionarias en milésimas', () => {
    expect(() => stockDespues('DESCUENTO', 1_000, 0)).toThrow('positiva');
    expect(() => stockDespues('DESCUENTO', 1_000, -5)).toThrow('positiva');
    expect(() => stockDespues('DESCUENTO', 1_000, 0.5)).toThrow('enteras');
  });

  it('RB-03 un movimiento es coherente solo si antes y después casan con su tipo', () => {
    const base = { cantidadMilesimas: 250, antesMilesimas: 10_000, motivo: 'Pedido creado' };
    expect(movimientoEsCoherente({ ...base, tipo: 'DESCUENTO', despuesMilesimas: 9_750 })).toBe(
      true,
    );
    expect(movimientoEsCoherente({ ...base, tipo: 'DESCUENTO', despuesMilesimas: 10_250 })).toBe(
      false,
    );
    expect(movimientoEsCoherente({ ...base, tipo: 'DEVOLUCION', despuesMilesimas: 10_250 })).toBe(
      true,
    );
    expect(movimientoEsCoherente({ ...base, tipo: 'DEVOLUCION', despuesMilesimas: 9_750 })).toBe(
      false,
    );
    expect(
      movimientoEsCoherente({ ...base, tipo: 'DESCUENTO', despuesMilesimas: 9_750, motivo: 'ab' }),
    ).toBe(false);
  });

  it('FR-017 el motivo de la devolución nombra la causa', () => {
    expect(motivoDeDevolucion('CANCELADO')).toBe('Cancelación del cliente');
    expect(motivoDeDevolucion('RECHAZADO', 'Sin producto fresco')).toBe(
      'Rechazado: Sin producto fresco',
    );
  });
});
