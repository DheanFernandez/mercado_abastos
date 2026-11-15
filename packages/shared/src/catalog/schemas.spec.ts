import { describe, expect, it } from 'vitest';
import { aCamposDeError } from '../validacion.js';
import {
  ajusteStockSchema,
  categoriaSchema,
  confirmarImagenSchema,
  edicionCategoriaSchema,
  edicionProductoSchema,
  estadoProductoRequestSchema,
  filtroProductosSchema,
  permisoSubidaSchema,
  productoSchema,
} from './schemas.js';

function campos(schema: { safeParse: (v: unknown) => any }, valor: unknown) {
  const result = schema.safeParse(valor);
  expect(result.success).toBe(false);
  return aCamposDeError(result.error);
}

const UUID = '6f1c1e9e-2f7a-4d3b-9c55-0d5b1f3a7e21';
const producto = {
  name: 'Plátano de seda',
  categoryId: UUID,
  saleMode: 'POR_KILO',
  presentation: 'kg',
  priceCents: 350,
  stock: '10.000',
};

describe('esquemas de catalog (spec 003)', () => {
  it('FR-001 nombre de categoría de 2 a 50 caracteres, recortado', () => {
    expect(categoriaSchema.parse({ name: '  Frutas  ' })).toEqual({ name: 'Frutas' });
    expect(campos(categoriaSchema, { name: ' A ' })[0]?.campo).toBe('name');
    expect(campos(categoriaSchema, { name: 'A'.repeat(51) })[0]?.campo).toBe('name');
  });

  it('FR-001 la edición de la categoría exige al menos un campo y rechaza desconocidos', () => {
    expect(edicionCategoriaSchema.safeParse({}).success).toBe(false);
    expect(edicionCategoriaSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(edicionCategoriaSchema.safeParse({ name: 'Verduras', id: UUID }).success).toBe(false);
  });

  it('FR-004 producto válido; nombre 2–80, descripción ≤ 500, presentación 1–30', () => {
    expect(productoSchema.parse({ ...producto, name: '  Plátano de seda ' }).name).toBe(
      'Plátano de seda',
    );
    expect(productoSchema.parse({ ...producto, description: '  ' }).description).toBeNull();
    expect(campos(productoSchema, { ...producto, name: 'A' })[0]?.campo).toBe('name');
    expect(campos(productoSchema, { ...producto, name: 'A'.repeat(81) })[0]?.campo).toBe('name');
    expect(campos(productoSchema, { ...producto, description: 'x'.repeat(501) })[0]?.campo).toBe(
      'description',
    );
    expect(campos(productoSchema, { ...producto, presentation: '' })[0]?.campo).toBe(
      'presentation',
    );
    expect(campos(productoSchema, { ...producto, presentation: 'x'.repeat(31) })[0]?.campo).toBe(
      'presentation',
    );
  });

  it('FR-005 el precio es un entero de céntimos entre 1 y 9 999 999', () => {
    for (const priceCents of [3.5, 0, -1, 10_000_000, '350', null]) {
      expect(campos(productoSchema, { ...producto, priceCents })[0]?.campo).toBe('priceCents');
    }
    expect(productoSchema.parse({ ...producto, priceCents: 9_999_999 }).priceCents).toBe(9_999_999);
    expect(productoSchema.parse({ ...producto, priceCents: 1 }).priceCents).toBe(1);
  });

  it('FR-004 modo de venta desconocido y campos extra se rechazan', () => {
    expect(campos(productoSchema, { ...producto, saleMode: 'POR_CAJA' })[0]?.campo).toBe(
      'saleMode',
    );
    expect(productoSchema.safeParse({ ...producto, status: 'INACTIVO' }).success).toBe(false);
    expect(productoSchema.safeParse({ ...producto, stallId: UUID }).success).toBe(false);
  });

  it('FR-011 la cantidad es un texto decimal de hasta 3 decimales y 9 999 999.999', () => {
    for (const stock of ['0', '8.500', '9999999.999', '12']) {
      expect(productoSchema.parse({ ...producto, stock }).stock).toBe(stock);
    }
    for (const stock of ['-1', '1.2345', '10000000', '1,5', 'abc', '', 5, null]) {
      expect(campos(productoSchema, { ...producto, stock })[0]?.campo).toBe('stock');
    }
  });

  it('FR-011 en un producto por unidad la cantidad debe ser entera (400 sobre stock, antes de cualquier propiedad)', () => {
    expect(productoSchema.parse({ ...producto, saleMode: 'POR_UNIDAD', stock: '12' }).stock).toBe(
      '12',
    );
    expect(
      productoSchema.parse({ ...producto, saleMode: 'POR_UNIDAD', stock: '12.000' }).stock,
    ).toBe('12.000');
    const errores = campos(productoSchema, { ...producto, saleMode: 'POR_UNIDAD', stock: '2.500' });
    expect(errores).toHaveLength(1);
    expect(errores[0]?.campo).toBe('stock');
    expect(productoSchema.parse({ ...producto, stock: '2.350' }).stock).toBe('2.350');
  });

  it('FR-008 la edición no admite el modo de venta ni el stock y exige al menos un campo', () => {
    expect(edicionProductoSchema.safeParse({}).success).toBe(false);
    expect(edicionProductoSchema.safeParse({ saleMode: 'POR_UNIDAD' }).success).toBe(false);
    expect(edicionProductoSchema.safeParse({ stock: '1' }).success).toBe(false);
    expect(edicionProductoSchema.parse({ priceCents: 380 })).toEqual({ priceCents: 380 });
    expect(edicionProductoSchema.parse({ description: null })).toEqual({ description: null });
  });

  it('FR-006 el estado del producto es ACTIVO o INACTIVO', () => {
    expect(estadoProductoRequestSchema.parse({ status: 'INACTIVO' })).toEqual({
      status: 'INACTIVO',
    });
    expect(campos(estadoProductoRequestSchema, { status: 'SUSPENDIDO' })[0]?.campo).toBe('status');
  });

  it('FR-012 el ajuste de stock lleva cantidad y motivo de 5 a 200 caracteres', () => {
    expect(ajusteStockSchema.parse({ stock: '8.500', reason: ' merma ' })).toEqual({
      stock: '8.500',
      reason: 'merma',
    });
    expect(campos(ajusteStockSchema, { stock: '8.500', reason: 'abc' })[0]?.campo).toBe('reason');
    expect(campos(ajusteStockSchema, { stock: '8.500', reason: 'x'.repeat(201) })[0]?.campo).toBe(
      'reason',
    );
    expect(campos(ajusteStockSchema, { stock: '8.500' })[0]?.campo).toBe('reason');
    expect(campos(ajusteStockSchema, { stock: '-2', reason: 'merma' })[0]?.campo).toBe('stock');
  });

  it('FR-015 el permiso de subida solo admite JPG, PNG o WebP de hasta 2 MB', () => {
    expect(permisoSubidaSchema.parse({ contentType: 'image/webp', sizeBytes: 2_097_152 })).toEqual({
      contentType: 'image/webp',
      sizeBytes: 2_097_152,
    });
    expect(campos(permisoSubidaSchema, { contentType: 'image/gif', sizeBytes: 10 })[0]?.campo).toBe(
      'contentType',
    );
    for (const sizeBytes of [0, -1, 2_097_153, 1.5, '100']) {
      expect(campos(permisoSubidaSchema, { contentType: 'image/png', sizeBytes })[0]?.campo).toBe(
        'sizeBytes',
      );
    }
    expect(permisoSubidaSchema.safeParse({}).success).toBe(false);
  });

  it('FR-016 la confirmación lleva una ruta de hasta 200 caracteres', () => {
    expect(confirmarImagenSchema.parse({ path: 'puestos/x/y.webp' })).toEqual({
      path: 'puestos/x/y.webp',
    });
    expect(campos(confirmarImagenSchema, { path: 'x'.repeat(201) })[0]?.campo).toBe('path');
    expect(campos(confirmarImagenSchema, {})[0]?.campo).toBe('path');
  });

  it('FR-009 los filtros del listado son opcionales y validan sus valores', () => {
    expect(filtroProductosSchema.parse({})).toEqual({});
    expect(
      filtroProductosSchema.parse({ status: 'ACTIVO', categoryId: UUID, q: ' plát ' }),
    ).toEqual({ status: 'ACTIVO', categoryId: UUID, q: 'plát' });
    expect(campos(filtroProductosSchema, { status: 'X' })[0]?.campo).toBe('status');
    expect(campos(filtroProductosSchema, { categoryId: 'no' })[0]?.campo).toBe('categoryId');
  });
});
