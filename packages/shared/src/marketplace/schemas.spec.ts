import { describe, expect, it } from 'vitest';
import { edicionCategoriaSchema } from '../catalog/schemas.js';
import { cotizarInputSchema } from '../orders/schemas.js';
import { filtrosProductosPublicosSchema } from './schemas.js';

const UUID = '3f0a6f0e-7a3c-4d3b-9a43-0d6a1c1f9a11';

describe('Spec 011: filtros públicos del catálogo (FR-024)', () => {
  it('sin orden se usa "nombre" y el límite por defecto sigue siendo 20', () => {
    const r = filtrosProductosPublicosSchema.parse({});
    expect(r.orden).toBe('nombre');
    expect(r.limit).toBe(20);
  });
  it('acepta los 4 órdenes y una categoría por slug', () => {
    for (const orden of ['recientes', 'precio_asc', 'precio_desc', 'nombre']) {
      expect(
        filtrosProductosPublicosSchema.safeParse({ orden, categoria: 'frutas-secas' }).success,
      ).toBe(true);
    }
  });
  it('un orden desconocido, una categoría mal formada o un límite fuera de rango dan error', () => {
    expect(filtrosProductosPublicosSchema.safeParse({ orden: 'barato' }).success).toBe(false);
    expect(filtrosProductosPublicosSchema.safeParse({ categoria: 'Frutas Secas' }).success).toBe(
      false,
    );
    expect(filtrosProductosPublicosSchema.safeParse({ categoria: '-x' }).success).toBe(false);
    expect(filtrosProductosPublicosSchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(filtrosProductosPublicosSchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(filtrosProductosPublicosSchema.safeParse({ limit: '50' }).success).toBe(true);
  });
});

describe('Spec 011: edición de categorías (FR-022)', () => {
  it('acepta imagen propia o https, orden y slug', () => {
    const r = edicionCategoriaSchema.safeParse({
      imageUrl: '/images/categorias/frutas.jpg',
      order: 20,
      slug: 'frutas',
    });
    expect(r.success).toBe(true);
    expect(
      edicionCategoriaSchema.safeParse({ imageUrl: 'https://cdn.ejemplo.pe/f.jpg' }).success,
    ).toBe(true);
    expect(edicionCategoriaSchema.safeParse({ imageUrl: null }).success).toBe(true);
  });
  it('rechaza imagen inválida, orden fuera de rango, slug inválido y cuerpo vacío', () => {
    expect(edicionCategoriaSchema.safeParse({ imageUrl: 'http://inseguro.pe/a.jpg' }).success).toBe(
      false,
    );
    expect(edicionCategoriaSchema.safeParse({ imageUrl: 'javascript:alert(1)' }).success).toBe(
      false,
    );
    expect(edicionCategoriaSchema.safeParse({ imageUrl: '/otra/ruta.jpg' }).success).toBe(false);
    expect(edicionCategoriaSchema.safeParse({ order: -1 }).success).toBe(false);
    expect(edicionCategoriaSchema.safeParse({ order: 10_000 }).success).toBe(false);
    expect(edicionCategoriaSchema.safeParse({ order: 1.5 }).success).toBe(false);
    expect(edicionCategoriaSchema.safeParse({ slug: 'Con Espacios' }).success).toBe(false);
    expect(edicionCategoriaSchema.safeParse({}).success).toBe(false);
  });
});

describe('Spec 011: cotizar (FR-025)', () => {
  it('pide de 1 a 50 ítems y no pide dirección', () => {
    expect(
      cotizarInputSchema.safeParse({ items: [{ productId: UUID, quantity: '1' }] }).success,
    ).toBe(true);
    expect(cotizarInputSchema.safeParse({ items: [] }).success).toBe(false);
    expect(
      cotizarInputSchema.safeParse({ items: Array(51).fill({ productId: UUID, quantity: '1' }) })
        .success,
    ).toBe(false);
  });
  it('descarta un precio enviado por el cliente', () => {
    const r = cotizarInputSchema.parse({
      items: [{ productId: UUID, quantity: '2', priceCents: 1 }],
    });
    expect(r.items[0]).toEqual({ productId: UUID, quantity: '2' });
  });
});
