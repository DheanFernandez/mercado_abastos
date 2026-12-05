import { describe, expect, it } from 'vitest';
import {
  ESTADOS_PAGO,
  ESTADOS_PEDIDO,
  ESTADOS_SUBPEDIDO,
  type EstadoPago,
  type EstadoPedido,
  type EstadoSubpedido,
} from '../orders/enums.js';
import { estadoVisible } from './estado-visible.js';

const TONOS = ['aviso', 'exito', 'peligro', 'neutro', 'info'];
const sub = (estado: EstadoSubpedido, pago: EstadoPago) =>
  estadoVisible({ tipo: 'subpedido', estado, pago });
const ped = (estado: EstadoPedido, pago: EstadoPago, subpedidos?: EstadoSubpedido[]) =>
  estadoVisible({ tipo: 'pedido', estado, pago, subpedidos });

describe('FR-006 estadoVisible: una sola etiqueta por combinación', () => {
  it('SC-004 recorre TODAS las combinaciones de pedido (5 × 7) sin lanzar y con etiqueta, tono y terminal válidos', () => {
    let n = 0;
    for (const estado of ESTADOS_PEDIDO) {
      for (const pago of ESTADOS_PAGO) {
        const r = ped(estado, pago, estado === 'EN_PROCESO' ? ['RECOGIDO', 'LISTO'] : undefined);
        expect(r.label.length).toBeGreaterThan(0);
        expect(TONOS).toContain(r.tone);
        expect(typeof r.terminal).toBe('boolean');
        n++;
      }
    }
    expect(n).toBe(35);
  });

  it('SC-004 recorre TODAS las combinaciones de subpedido (7 × 7)', () => {
    let n = 0;
    for (const estado of ESTADOS_SUBPEDIDO) {
      for (const pago of ESTADOS_PAGO) {
        const r = sub(estado, pago);
        expect(r.label.length).toBeGreaterThan(0);
        expect(TONOS).toContain(r.tone);
        n++;
      }
    }
    expect(n).toBe(49);
  });

  it('las combinaciones válidas nunca caen en "Estado no disponible"', () => {
    const validas: [EstadoSubpedido, EstadoPago][] = [
      ['PENDIENTE', 'PENDIENTE_PAGO'],
      ['PENDIENTE', 'RECHAZADO_PAGO'],
      ['CANCELADO', 'EXPIRADO'],
      ['CANCELADO', 'RECHAZADO_PAGO'],
      ['PENDIENTE', 'PAGADO'],
      ['ACEPTADO', 'PAGADO'],
      ['LISTO', 'PAGADO'],
      ['RECOGIDO', 'PAGADO'],
      ['ENTREGADO', 'PAGADO'],
      ['RECHAZADO', 'PAGADO'],
      ['CANCELADO', 'REEMBOLSADO'],
      ['ENTREGADO', 'REEMBOLSADO_PARCIAL'],
      ['PENDIENTE', 'NO_APLICA'],
      ['ENTREGADO', 'NO_APLICA'],
    ];
    for (const [e, p] of validas)
      expect(sub(e, p).label, `${e}/${p}`).not.toBe('Estado no disponible');
  });

  it('ejemplos de la spec', () => {
    expect(sub('PENDIENTE', 'PENDIENTE_PAGO')).toEqual({
      label: 'Falta pagar',
      tone: 'aviso',
      terminal: false,
    });
    expect(ped('PENDIENTE', 'PAGADO')).toEqual({
      label: 'Pagado · en preparación',
      tone: 'info',
      terminal: false,
    });
    expect(ped('ENTREGADO', 'PAGADO')).toEqual({
      label: 'Entregado',
      tone: 'exito',
      terminal: true,
    });
    expect(ped('CANCELADO', 'EXPIRADO')).toEqual({
      label: 'Venció sin pagar',
      tone: 'neutro',
      terminal: true,
    });
    expect(ped('CANCELADO', 'REEMBOLSADO')).toEqual({
      label: 'Reembolsado',
      tone: 'neutro',
      terminal: true,
    });
    expect(ped('CANCELADO', 'PAGADO')).toEqual({
      label: 'Cancelado',
      tone: 'peligro',
      terminal: true,
    });
    expect(sub('RECHAZADO', 'PAGADO').label).toBe('Rechazado por el puesto');
    expect(ped('PENDIENTE', 'RECHAZADO_PAGO')).toEqual({
      label: 'Pago rechazado',
      tone: 'peligro',
      terminal: false,
    });
    expect(ped('PENDIENTE', 'NO_APLICA').label).toBe('En preparación');
  });

  it('"En camino" para el pedido con algún subpedido recogido y no todos entregados', () => {
    expect(ped('EN_PROCESO', 'PAGADO', ['RECOGIDO', 'LISTO']).label).toBe('En camino');
    expect(ped('EN_PROCESO', 'PAGADO', ['RECOGIDO', 'CANCELADO']).label).toBe('En camino');
    expect(ped('EN_PROCESO', 'PAGADO', ['PENDIENTE', 'LISTO']).label).toBe(
      'Pagado · en preparación',
    );
    expect(sub('RECOGIDO', 'PAGADO').label).toBe('En camino');
  });

  it('"Listo para recoger" cuando el pedido o subpedido está LISTO', () => {
    expect(ped('LISTO', 'PAGADO', ['LISTO', 'LISTO']).label).toBe('Listo para recoger');
    expect(sub('LISTO', 'PAGADO').label).toBe('Listo para recoger');
  });

  it('el reembolso parcial añade el sufijo solo si el estado no es terminal', () => {
    expect(ped('EN_PROCESO', 'REEMBOLSADO_PARCIAL', ['LISTO', 'ACEPTADO']).label).toBe(
      'Pagado · en preparación · reembolso parcial',
    );
    expect(ped('ENTREGADO', 'REEMBOLSADO_PARCIAL').label).toBe('Entregado');
  });

  it('terminal: entregado, cancelado, vencido, reembolsado y rechazado; el resto no', () => {
    expect(ped('ENTREGADO', 'PAGADO').terminal).toBe(true);
    expect(ped('CANCELADO', 'PAGADO').terminal).toBe(true);
    expect(ped('CANCELADO', 'EXPIRADO').terminal).toBe(true);
    expect(ped('CANCELADO', 'REEMBOLSADO').terminal).toBe(true);
    expect(sub('RECHAZADO', 'PAGADO').terminal).toBe(true);
    expect(ped('PENDIENTE', 'PENDIENTE_PAGO').terminal).toBe(false);
    expect(ped('PENDIENTE', 'RECHAZADO_PAGO').terminal).toBe(false);
    expect(ped('LISTO', 'PAGADO').terminal).toBe(false);
  });

  it('una combinación imposible (ENTREGADO sin pagar) da "Estado no disponible" sin lanzar', () => {
    expect(ped('ENTREGADO', 'PENDIENTE_PAGO')).toEqual({
      label: 'Estado no disponible',
      tone: 'neutro',
      terminal: false,
    });
    expect(sub('LISTO', 'EXPIRADO').label).toBe('Estado no disponible');
  });
});
