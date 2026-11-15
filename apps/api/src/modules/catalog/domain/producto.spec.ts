import {
  aCantidad,
  aMilesimas,
  diferenciaProducto,
  normalizarEspacios,
  validarStockPorModo,
} from './producto.js';
import type { Producto } from './tipos.js';

const BASE: Producto = {
  id: 'p1',
  puestoId: 's1',
  categoriaId: 'c1',
  nombre: 'Plátano de seda',
  descripcion: null,
  modoVenta: 'POR_KILO',
  presentacion: 'kg',
  precioCentimos: 350,
  estado: 'ACTIVO',
  stockMilesimas: 10_000,
  creadoEn: new Date(0),
  actualizadoEn: new Date(0),
};

describe('cantidad en milésimas (FR-011)', () => {
  it('FR-011 convierte texto decimal a milésimas enteras sin pasar por flotantes', () => {
    expect(aMilesimas('8.500')).toBe(8500);
    expect(aMilesimas('8.5')).toBe(8500);
    expect(aMilesimas('12')).toBe(12_000);
    expect(aMilesimas('0.001')).toBe(1);
    expect(aMilesimas('9999999.999')).toBe(9_999_999_999);
    expect(aMilesimas('0.1') + aMilesimas('0.2')).toBe(aMilesimas('0.3'));
  });

  it('FR-011 formatea siempre con 3 decimales', () => {
    expect(aCantidad(8500)).toBe('8.500');
    expect(aCantidad(12_000)).toBe('12.000');
    expect(aCantidad(1)).toBe('0.001');
    expect(aCantidad(0)).toBe('0.000');
  });
});

describe('stock según el modo de venta (FR-011)', () => {
  it('FR-011 un producto por unidad solo admite cantidades enteras', () => {
    expect(() => validarStockPorModo('POR_UNIDAD', 12_000)).not.toThrow();
    expect(() => validarStockPorModo('POR_UNIDAD', 2_500)).toThrow(
      expect.objectContaining({
        codigo: 'VALIDACION',
        details: { campos: [{ campo: 'stock', mensaje: expect.stringContaining('entero') }] },
      }),
    );
  });

  it('FR-011 un producto por kilo admite 3 decimales', () => {
    expect(() => validarStockPorModo('POR_KILO', 2_350)).not.toThrow();
    expect(() => validarStockPorModo('POR_KILO', 0)).not.toThrow();
  });

  it('FR-011 rechaza stock negativo, no entero en milésimas o mayor que 9 999 999.999', () => {
    for (const milesimas of [-1, 1.5, 10_000_000_000, Number.NaN]) {
      expect(() => validarStockPorModo('POR_KILO', milesimas)).toThrow(
        expect.objectContaining({ codigo: 'VALIDACION' }),
      );
    }
  });
});

describe('normalización de nombres', () => {
  it('normaliza espacios repetidos y extremos, y conserva tildes y ñ', () => {
    expect(normalizarEspacios('  Piña   golden  ')).toBe('Piña golden');
    expect(normalizarEspacios('Limón\t sutil')).toBe('Limón sutil');
    expect(normalizarEspacios('Ñame')).toBe('Ñame');
  });
});

describe('diferencia entre productos para auditar (FR-026)', () => {
  it('FR-026 devuelve solo los campos que cambian, con valor anterior y nuevo', () => {
    expect(diferenciaProducto(BASE, { precioCentimos: 380, nombre: 'Plátano de seda' })).toEqual({
      priceCents: { antes: 350, despues: 380 },
    });
    expect(
      diferenciaProducto(BASE, {
        nombre: 'Plátano isla',
        descripcion: 'Maduro',
        presentacion: 'kg',
      }),
    ).toEqual({
      name: { antes: 'Plátano de seda', despues: 'Plátano isla' },
      description: { antes: null, despues: 'Maduro' },
    });
    expect(diferenciaProducto(BASE, { categoriaId: 'c2' })).toEqual({
      categoryId: { antes: 'c1', despues: 'c2' },
    });
  });

  it('FR-026 sin cambios reales devuelve un objeto vacío', () => {
    expect(diferenciaProducto(BASE, {})).toEqual({});
    expect(diferenciaProducto(BASE, { precioCentimos: 350, descripcion: null })).toEqual({});
  });
});
