import { ACCIONES_SUBPEDIDO, ESTADOS_SUBPEDIDO } from '@mercado/shared';
import { describe, expect, it } from 'vitest';
import {
  devuelveStock,
  ESTADOS_FINALES,
  resolverTransicion,
  TRANSICIONES,
  type RolDeTransicion,
} from './transiciones.js';

const ROLES: RolDeTransicion[] = ['CLIENTE', 'COMERCIANTE'];

describe('máquina de estados del subpedido (FR-016)', () => {
  it('FR-013 spec 008: PENDIENTE → LISTO directo (ACEPTADO es opcional) y rechazo también desde ACEPTADO', () => {
    expect(resolverTransicion('PENDIENTE', 'MARCAR_LISTO', 'COMERCIANTE')).toBe('LISTO');
    expect(resolverTransicion('ACEPTADO', 'RECHAZAR', 'COMERCIANTE')).toBe('RECHAZADO');
    expect(resolverTransicion('PENDIENTE', 'MARCAR_LISTO', 'CLIENTE')).toBeNull();
  });

  it('FR-016 el comerciante recorre PENDIENTE → ACEPTADO → LISTO y ahí termina su parte (spec 009)', () => {
    expect(resolverTransicion('PENDIENTE', 'ACEPTAR', 'COMERCIANTE')).toBe('ACEPTADO');
    expect(resolverTransicion('ACEPTADO', 'MARCAR_LISTO', 'COMERCIANTE')).toBe('LISTO');
    for (const accion of ACCIONES_SUBPEDIDO) {
      expect(resolverTransicion('LISTO', accion, 'COMERCIANTE'), accion).toBeNull();
    }
  });

  it('FR-006 spec 009: un subpedido RECOGIDO no admite rechazo ni cancelación ni ninguna acción de comerciante o cliente', () => {
    for (const accion of ACCIONES_SUBPEDIDO) {
      for (const rol of ROLES) {
        expect(resolverTransicion('RECOGIDO', accion, rol), `${accion} ${rol}`).toBeNull();
      }
    }
  });

  it('FR-016 el cliente cancela solo desde PENDIENTE y el comerciante rechaza solo desde PENDIENTE o ACEPTADO', () => {
    expect(resolverTransicion('PENDIENTE', 'CANCELAR', 'CLIENTE')).toBe('CANCELADO');
    expect(resolverTransicion('PENDIENTE', 'RECHAZAR', 'COMERCIANTE')).toBe('RECHAZADO');
    for (const estado of ESTADOS_SUBPEDIDO.filter((e) => e !== 'PENDIENTE')) {
      expect(resolverTransicion(estado, 'CANCELAR', 'CLIENTE'), estado).toBeNull();
    }
    for (const estado of ESTADOS_SUBPEDIDO.filter((e) => e !== 'PENDIENTE' && e !== 'ACEPTADO')) {
      expect(resolverTransicion(estado, 'RECHAZAR', 'COMERCIANTE'), estado).toBeNull();
    }
  });

  it('FR-016 el rol equivocado nunca puede (el cliente no acepta, el comerciante no cancela)', () => {
    expect(resolverTransicion('PENDIENTE', 'ACEPTAR', 'CLIENTE')).toBeNull();
    expect(resolverTransicion('PENDIENTE', 'CANCELAR', 'COMERCIANTE')).toBeNull();
    expect(resolverTransicion('ACEPTADO', 'MARCAR_LISTO', 'CLIENTE')).toBeNull();
  });

  it('FR-019 los estados finales no admiten ninguna transición', () => {
    for (const estado of ESTADOS_FINALES) {
      for (const accion of ACCIONES_SUBPEDIDO) {
        for (const rol of ROLES) {
          expect(resolverTransicion(estado, accion, rol), `${estado} ${accion} ${rol}`).toBeNull();
        }
      }
    }
  });

  it('FR-019 matriz completa: solo las 6 transiciones de la tabla están permitidas (5 de la 005 + 2 de la spec 008 − ENTREGAR de la spec 009)', () => {
    let permitidas = 0;
    for (const estado of ESTADOS_SUBPEDIDO) {
      for (const accion of ACCIONES_SUBPEDIDO) {
        for (const rol of ROLES) {
          if (resolverTransicion(estado, accion, rol) !== null) permitidas++;
        }
      }
    }
    expect(permitidas).toBe(6);
    expect(TRANSICIONES).toHaveLength(6);
  });

  it('FR-017 solo CANCELADO y RECHAZADO devuelven el stock', () => {
    for (const estado of ESTADOS_SUBPEDIDO) {
      expect(devuelveStock(estado), estado).toBe(estado === 'CANCELADO' || estado === 'RECHAZADO');
    }
  });
});
