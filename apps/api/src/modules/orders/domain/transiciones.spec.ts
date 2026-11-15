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
  it('FR-016 el comerciante recorre PENDIENTE → ACEPTADO → LISTO → ENTREGADO', () => {
    expect(resolverTransicion('PENDIENTE', 'ACEPTAR', 'COMERCIANTE')).toBe('ACEPTADO');
    expect(resolverTransicion('ACEPTADO', 'MARCAR_LISTO', 'COMERCIANTE')).toBe('LISTO');
    expect(resolverTransicion('LISTO', 'ENTREGAR', 'COMERCIANTE')).toBe('ENTREGADO');
  });

  it('FR-016 el cliente cancela solo desde PENDIENTE y el comerciante rechaza solo desde PENDIENTE', () => {
    expect(resolverTransicion('PENDIENTE', 'CANCELAR', 'CLIENTE')).toBe('CANCELADO');
    expect(resolverTransicion('PENDIENTE', 'RECHAZAR', 'COMERCIANTE')).toBe('RECHAZADO');
    for (const estado of ESTADOS_SUBPEDIDO.filter((e) => e !== 'PENDIENTE')) {
      expect(resolverTransicion(estado, 'CANCELAR', 'CLIENTE'), estado).toBeNull();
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

  it('FR-019 matriz completa: solo las 5 transiciones de la tabla están permitidas', () => {
    let permitidas = 0;
    for (const estado of ESTADOS_SUBPEDIDO) {
      for (const accion of ACCIONES_SUBPEDIDO) {
        for (const rol of ROLES) {
          if (resolverTransicion(estado, accion, rol) !== null) permitidas++;
        }
      }
    }
    expect(permitidas).toBe(5);
    expect(TRANSICIONES).toHaveLength(5);
  });

  it('FR-017 solo CANCELADO y RECHAZADO devuelven el stock', () => {
    for (const estado of ESTADOS_SUBPEDIDO) {
      expect(devuelveStock(estado), estado).toBe(estado === 'CANCELADO' || estado === 'RECHAZADO');
    }
  });
});
