import { describe, expect, it } from 'vitest';
import { CodigoError, ESTADO_HTTP_POR_CODIGO } from '../errors.js';
import { ACCIONES_AUDITORIA } from '../audit/acciones.js';
import { aCamposDeError } from '../validacion.js';
import { filtrosProductosPublicosSchema, lookupProductosSchema } from '../marketplace/schemas.js';
import {
  cantidadPedidoSchema,
  crearPedidoSchema,
  errorDeCantidad,
  rechazoSchema,
} from './schemas.js';

const UUID = '6f1c1e9e-2f7a-4d3b-9c55-0d5b1f3a7e21';

describe('esquemas de pedidos (specs 005+006)', () => {
  it('FR-008 POR_UNIDAD acepta enteros desde 1 y rechaza el resto', () => {
    const esquema = cantidadPedidoSchema('POR_UNIDAD');
    expect(esquema.parse('1')).toBe('1');
    expect(esquema.parse('3')).toBe('3');
    for (const malo of ['0', '1.5', '-1', '0.999', 'abc', '']) {
      expect(esquema.safeParse(malo).success, malo).toBe(false);
    }
  });

  it('FR-008 POR_KILO acepta 0,25 y múltiplos y rechaza el resto', () => {
    const esquema = cantidadPedidoSchema('POR_KILO');
    expect(esquema.parse('0.25')).toBe('0.25');
    expect(esquema.parse('0.5')).toBe('0.5');
    expect(esquema.parse('1,75')).toBe('1.75');
    for (const malo of ['0.1', '0.3', '0', '100.25', '0.2501']) {
      expect(esquema.safeParse(malo).success, malo).toBe(false);
    }
  });

  it('FR-008 errorDeCantidad usa milésimas enteras y el máximo de 100', () => {
    expect(errorDeCantidad('POR_KILO', 250)).toBeNull();
    expect(errorDeCantidad('POR_KILO', 100_000)).toBeNull();
    expect(errorDeCantidad('POR_KILO', 100_250)).not.toBeNull();
    expect(errorDeCantidad('POR_UNIDAD', 100_000)).toBeNull();
    expect(errorDeCantidad('POR_UNIDAD', 101_000)).not.toBeNull();
    expect(errorDeCantidad('POR_UNIDAD', 1.5)).not.toBeNull();
  });

  it('FR-027 el pedido exige de 1 a 50 ítems con productId UUID', () => {
    const item = { productId: UUID, quantity: '1' };
    const address = 'Jr. Los Olivos 123, casa verde';
    expect(crearPedidoSchema.safeParse({ items: [], address }).success).toBe(false);
    expect(crearPedidoSchema.safeParse({ items: Array(51).fill(item), address }).success).toBe(
      false,
    );
    expect(crearPedidoSchema.safeParse({ items: Array(50).fill(item), address }).success).toBe(
      true,
    );
    const r = crearPedidoSchema.safeParse({
      items: [{ productId: 'x', quantity: '1' }],
      address,
    });
    expect(r.success).toBe(false);
    if (!r.success) expect(aCamposDeError(r.error)[0]?.campo).toBe('items.0.productId');
  });

  it('SC-004 FR-010 los campos de precio se descartan sin error', () => {
    const r = crearPedidoSchema.parse({
      total: 1,
      address: 'Av. Perú 450',
      items: [{ productId: UUID, quantity: '2', priceCents: 1, unitPrice: 1, subtotal: 1 }],
    });
    expect(r).toEqual({ items: [{ productId: UUID, quantity: '2' }], address: 'Av. Perú 450' });
  });

  it('FR-001 spec 009 la dirección y referencia es obligatoria, de 5 a 200 caracteres y recortada', () => {
    const items = [{ productId: UUID, quantity: '1' }];
    expect(crearPedidoSchema.safeParse({ items }).success).toBe(false);
    expect(crearPedidoSchema.safeParse({ items, address: '   ' }).success).toBe(false);
    expect(crearPedidoSchema.safeParse({ items, address: 'abc' }).success).toBe(false);
    expect(crearPedidoSchema.safeParse({ items, address: 'x'.repeat(201) }).success).toBe(false);
    expect(
      crearPedidoSchema.parse({ items, address: '  Calle 5, frente al parque  ' }).address,
    ).toBe('Calle 5, frente al parque');
    expect(crearPedidoSchema.safeParse({ items, address: 'x'.repeat(200) }).success).toBe(true);
  });

  it('FR-016 el motivo de rechazo va de 5 a 200 caracteres, recortado', () => {
    expect(rechazoSchema.parse({ reason: '  Sin stock real  ' })).toEqual({
      reason: 'Sin stock real',
    });
    expect(rechazoSchema.safeParse({ reason: 'no' }).success).toBe(false);
    expect(rechazoSchema.safeParse({ reason: 'x'.repeat(201) }).success).toBe(false);
    expect(rechazoSchema.safeParse({}).success).toBe(false);
  });

  it('FR-003 filtros públicos: q ≤ 80, limit 1–50, categoryId UUID', () => {
    expect(filtrosProductosPublicosSchema.parse({}).limit).toBe(20);
    expect(filtrosProductosPublicosSchema.parse({ limit: '10', q: ' pla ' })).toMatchObject({
      limit: 10,
      q: 'pla',
    });
    for (const malo of [
      { limit: '0' },
      { limit: '51' },
      { q: 'x'.repeat(81) },
      { categoryId: 'no' },
      { after: 'x'.repeat(301) },
    ]) {
      expect(filtrosProductosPublicosSchema.safeParse(malo).success).toBe(false);
    }
  });

  it('FR-007 lookup acepta de 1 a 50 UUID distintos', () => {
    expect(lookupProductosSchema.parse({ ids: `${UUID},${UUID}` }).ids).toEqual([UUID]);
    expect(lookupProductosSchema.safeParse({ ids: 'a,b' }).success).toBe(false);
    expect(lookupProductosSchema.safeParse({}).success).toBe(false);
    const muchos = Array.from(
      { length: 51 },
      (_, i) => `6f1c1e9e-2f7a-4d3b-9c55-${String(i).padStart(12, '0')}`,
    ).join(',');
    expect(lookupProductosSchema.safeParse({ ids: muchos }).success).toBe(false);
  });

  it('FR-013 STOCK_INSUFICIENTE es un código estable con estado 409', () => {
    expect(CodigoError.STOCK_INSUFICIENTE).toBe('STOCK_INSUFICIENTE');
    expect(ESTADO_HTTP_POR_CODIGO.STOCK_INSUFICIENTE).toBe(409);
  });

  it('FR-024 hay 71 acciones de auditoría (40 de la 003 + 8 de la 005 + 14 de pago de la 008 + 8 de la 009 + 1 de la 011)', () => {
    expect(ACCIONES_AUDITORIA).toHaveLength(71);
    for (const a of [
      'PEDIDO_CREADO',
      'SUBPEDIDO_ACEPTADO',
      'SUBPEDIDO_RECHAZADO',
      'SUBPEDIDO_LISTO',
      'SUBPEDIDO_ENTREGADO',
      'PEDIDO_CANCELADO',
      'STOCK_DESCONTADO',
      'STOCK_DEVUELTO',
    ]) {
      expect(ACCIONES_AUDITORIA).toContain(a);
    }
  });
});
