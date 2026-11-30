import { describe, expect, it } from 'vitest';
import {
  esFormatoPin,
  esPedidoActivo,
  esTomable,
  etiquetaRecogido,
  intentosRestantes,
  puedeEntregar,
  puedeRecoger,
} from './entrega.js';

describe('entrega con repartidor (spec 009)', () => {
  it('FR-005 solo un subpedido LISTO se puede recoger', () => {
    expect(puedeRecoger('LISTO')).toBe(true);
    for (const e of [
      'PENDIENTE',
      'ACEPTADO',
      'RECOGIDO',
      'ENTREGADO',
      'CANCELADO',
      'RECHAZADO',
    ] as const) {
      expect(puedeRecoger(e)).toBe(false);
    }
  });

  it('FR-010 se puede entregar cuando todos los vivos por entregar están RECOGIDO (ignora cancelados y rechazados)', () => {
    expect(puedeEntregar(['RECOGIDO', 'RECOGIDO'])).toBe(true);
    expect(puedeEntregar(['RECOGIDO', 'CANCELADO', 'RECHAZADO'])).toBe(true);
    expect(puedeEntregar(['RECOGIDO', 'LISTO'])).toBe(false);
    expect(puedeEntregar(['RECOGIDO', 'PENDIENTE'])).toBe(false);
    expect(puedeEntregar(['CANCELADO', 'RECHAZADO'])).toBe(false);
    expect(puedeEntregar(['ENTREGADO', 'ENTREGADO'])).toBe(false);
    expect(puedeEntregar([])).toBe(false);
  });

  it('FR-003 un pedido sigue activo mientras algún subpedido no esté entregado ni sin efecto', () => {
    expect(esPedidoActivo(['LISTO', 'CANCELADO'])).toBe(true);
    expect(esPedidoActivo(['RECOGIDO'])).toBe(true);
    expect(esPedidoActivo(['ENTREGADO', 'RECHAZADO'])).toBe(false);
    expect(esPedidoActivo(['CANCELADO'])).toBe(false);
  });

  it('FR-001 un pedido es tomable solo si queda algún subpedido sin recoger', () => {
    expect(esTomable(['PENDIENTE', 'RECHAZADO'])).toBe(true);
    expect(esTomable(['RECOGIDO'])).toBe(false);
    expect(esTomable(['RECHAZADO', 'CANCELADO'])).toBe(false);
  });

  it('FR-010 el PIN son 4 dígitos y los intentos restantes nunca son negativos', () => {
    expect(esFormatoPin('0042')).toBe(true);
    for (const malo of ['123', '12345', 'abcd', '12 4', '']) expect(esFormatoPin(malo)).toBe(false);
    expect(intentosRestantes(2, 5)).toBe(3);
    expect(intentosRestantes(7, 5)).toBe(0);
  });

  it('FR-008 la etiqueta del comerciante muestra el monto pagado al puesto', () => {
    expect(etiquetaRecogido(1250)).toBe('Recogido · pagado S/ 12.50');
  });
});
