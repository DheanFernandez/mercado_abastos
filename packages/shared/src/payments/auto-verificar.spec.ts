import { describe, expect, it } from 'vitest';
import { pedidosAAutoVerificar } from './auto-verificar.js';

describe('pedidosAAutoVerificar (auto-recuperación del pago)', () => {
  const lista = [
    { id: 'a', paymentStatus: 'PENDIENTE_PAGO' as const },
    { id: 'b', paymentStatus: 'PAGADO' as const },
    { id: 'c', paymentStatus: 'RECHAZADO_PAGO' as const },
    { id: 'd', paymentStatus: 'EXPIRADO' as const },
    { id: 'e', paymentStatus: 'PENDIENTE_PAGO' as const },
  ];

  it('solo pendientes o rechazados', () => {
    expect(pedidosAAutoVerificar(lista, new Set())).toEqual(['a', 'c', 'e']);
  });
  it('no repite los ya verificados', () => {
    expect(pedidosAAutoVerificar(lista, new Set(['a']))).toEqual(['c', 'e']);
  });
  it('respeta el máximo', () => {
    expect(pedidosAAutoVerificar(lista, new Set(), 2)).toEqual(['a', 'c']);
  });
});
