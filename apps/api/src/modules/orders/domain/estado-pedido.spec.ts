import type { EstadoSubpedido } from '@mercado/shared';
import { describe, expect, it } from 'vitest';
import { derivarEstadoPedido } from './estado-pedido.js';

const d = (...e: EstadoSubpedido[]) => derivarEstadoPedido(e);

describe('estado derivado del pedido (FR-018, research R7)', () => {
  it('FR-018 un solo subpedido: el pedido refleja su estado', () => {
    expect(d('PENDIENTE')).toBe('PENDIENTE');
    expect(d('ACEPTADO')).toBe('EN_PROCESO');
    expect(d('LISTO')).toBe('LISTO');
    expect(d('ENTREGADO')).toBe('ENTREGADO');
    expect(d('CANCELADO')).toBe('CANCELADO');
    expect(d('RECHAZADO')).toBe('CANCELADO');
  });

  it('FR-018 todos CANCELADO o RECHAZADO → CANCELADO', () => {
    expect(d('CANCELADO', 'RECHAZADO')).toBe('CANCELADO');
    expect(d('RECHAZADO', 'RECHAZADO', 'CANCELADO')).toBe('CANCELADO');
  });

  it('FR-018 todos los vigentes ENTREGADO → ENTREGADO, ignorando los cancelados o rechazados', () => {
    expect(d('ENTREGADO', 'ENTREGADO')).toBe('ENTREGADO');
    expect(d('ENTREGADO', 'CANCELADO')).toBe('ENTREGADO');
    expect(d('ENTREGADO', 'RECHAZADO', 'ENTREGADO')).toBe('ENTREGADO');
  });

  it('FR-018 todos LISTO o ENTREGADO (al menos uno LISTO) → LISTO', () => {
    expect(d('LISTO', 'LISTO')).toBe('LISTO');
    expect(d('LISTO', 'ENTREGADO')).toBe('LISTO');
    expect(d('LISTO', 'RECHAZADO')).toBe('LISTO');
  });

  it('FR-018 todos PENDIENTE → PENDIENTE, también si otros se cancelaron', () => {
    expect(d('PENDIENTE', 'PENDIENTE')).toBe('PENDIENTE');
    expect(d('PENDIENTE', 'CANCELADO')).toBe('PENDIENTE');
  });

  it('FR-018 avance parcial → EN_PROCESO', () => {
    expect(d('PENDIENTE', 'ACEPTADO')).toBe('EN_PROCESO');
    expect(d('ACEPTADO', 'ACEPTADO')).toBe('EN_PROCESO');
    expect(d('PENDIENTE', 'LISTO')).toBe('EN_PROCESO');
    expect(d('ACEPTADO', 'LISTO', 'RECHAZADO')).toBe('EN_PROCESO');
    expect(d('PENDIENTE', 'ENTREGADO')).toBe('EN_PROCESO');
  });

  it('FR-018 spec 009: RECOGIDO cuenta como avance en proceso y se entrega todo junto', () => {
    expect(d('RECOGIDO')).toBe('EN_PROCESO');
    expect(d('RECOGIDO', 'LISTO')).toBe('EN_PROCESO');
    expect(d('RECOGIDO', 'CANCELADO')).toBe('EN_PROCESO');
    expect(d('ENTREGADO', 'ENTREGADO', 'RECHAZADO')).toBe('ENTREGADO');
  });

  it('FR-018 sin subpedidos no hay pedido vigente → CANCELADO', () => {
    expect(derivarEstadoPedido([])).toBe('CANCELADO');
  });
});
