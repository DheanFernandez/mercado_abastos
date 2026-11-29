import { ESTADOS_PAGO, type EstadoPago, type EstadoPagoProveedor } from '@mercado/shared';
import {
  decidirPago,
  esPagable,
  estadoTrasReembolso,
  transicionDePagoValida,
  type EntradaDecision,
} from './estado-pago.js';

const VENCE = 1_760_000_000_000;
const AHORA_VIGENTE = VENCE - 60_000;
const AHORA_VENCIDO = VENCE + 60_000;

function entrada(
  estado: EstadoPago,
  status: EstadoPagoProveedor,
  extra: Partial<EntradaDecision> & {
    montoCents?: number;
    moneda?: string;
    aprobadoEnMs?: number | null;
  } = {},
): EntradaDecision {
  return {
    estado,
    totalCents: 3500,
    venceEnMs: estado === 'NO_APLICA' ? null : VENCE,
    ahoraMs: extra.ahoraMs ?? AHORA_VIGENTE,
    pago: {
      status,
      montoCents: extra.montoCents ?? 3500,
      moneda: extra.moneda ?? 'PEN',
      aprobadoEnMs: extra.aprobadoEnMs === undefined ? AHORA_VIGENTE : extra.aprobadoEnMs,
    },
  };
}

describe('máquina de estados de pago', () => {
  it('FR-005 solo existen las transiciones de data-model.md', () => {
    const validas = new Set([
      'PENDIENTE_PAGO>PAGADO',
      'PENDIENTE_PAGO>RECHAZADO_PAGO',
      'PENDIENTE_PAGO>EXPIRADO',
      'RECHAZADO_PAGO>PENDIENTE_PAGO',
      'RECHAZADO_PAGO>PAGADO',
      'RECHAZADO_PAGO>EXPIRADO',
      'PAGADO>REEMBOLSADO_PARCIAL',
      'PAGADO>REEMBOLSADO',
      'REEMBOLSADO_PARCIAL>REEMBOLSADO',
      'EXPIRADO>REEMBOLSADO',
    ]);
    for (const desde of ESTADOS_PAGO) {
      for (const hasta of ESTADOS_PAGO) {
        expect(transicionDePagoValida(desde, hasta), `${desde} → ${hasta}`).toBe(
          validas.has(`${desde}>${hasta}`),
        );
      }
    }
  });

  it('FR-005 NO_APLICA, REEMBOLSADO y los finales no avanzan', () => {
    for (const hasta of ESTADOS_PAGO) {
      expect(transicionDePagoValida('NO_APLICA', hasta)).toBe(false);
      expect(transicionDePagoValida('REEMBOLSADO', hasta)).toBe(false);
    }
  });

  it('solo PENDIENTE_PAGO y RECHAZADO_PAGO se pueden pagar', () => {
    expect(ESTADOS_PAGO.filter(esPagable).sort()).toEqual(['PENDIENTE_PAGO', 'RECHAZADO_PAGO']);
  });
});

describe('decidirPago (matriz de research R5)', () => {
  it('FR-007 aprobado con monto y moneda correctos en un pedido vigente → PAGADO', () => {
    for (const estado of ['PENDIENTE_PAGO', 'RECHAZADO_PAGO'] as const) {
      expect(decidirPago(entrada(estado, 'approved'))).toEqual({
        tipo: 'APLICAR',
        nuevoEstado: 'PAGADO',
      });
    }
  });

  it('FR-007 monto o moneda incorrectos → incidencia, sin cambiar el estado', () => {
    expect(decidirPago(entrada('PENDIENTE_PAGO', 'approved', { montoCents: 100 }))).toEqual({
      tipo: 'INCIDENCIA',
      motivo: 'MONTO',
    });
    expect(decidirPago(entrada('PENDIENTE_PAGO', 'approved', { moneda: 'USD' }))).toEqual({
      tipo: 'INCIDENCIA',
      motivo: 'MONEDA',
    });
    expect(decidirPago(entrada('EXPIRADO', 'approved', { montoCents: 100 }))).toEqual({
      tipo: 'INCIDENCIA',
      motivo: 'MONTO',
    });
  });

  it('FR-009 segundo pago aprobado en un pedido ya pagado → reembolso total del duplicado', () => {
    for (const estado of ['PAGADO', 'REEMBOLSADO_PARCIAL', 'REEMBOLSADO'] as const) {
      expect(decidirPago(entrada(estado, 'approved'))).toEqual({
        tipo: 'REEMBOLSAR',
        causa: 'DUPLICADO',
        expirarAntes: false,
      });
    }
  });

  it('FR-009 pago aprobado en un pedido EXPIRADO → reembolso total', () => {
    expect(decidirPago(entrada('EXPIRADO', 'approved'))).toEqual({
      tipo: 'REEMBOLSAR',
      causa: 'EXPIRADO',
      expirarAntes: false,
    });
  });

  it('FR-011 vencido por reloj pero sin barrer: vale si se aprobó dentro del plazo', () => {
    const enTiempo = entrada('PENDIENTE_PAGO', 'approved', {
      ahoraMs: AHORA_VENCIDO,
      aprobadoEnMs: VENCE - 1000,
    });
    expect(decidirPago(enTiempo)).toEqual({ tipo: 'APLICAR', nuevoEstado: 'PAGADO' });
  });

  it('FR-011 vencido por reloj y aprobado fuera de plazo (o sin fecha) → expirar y reembolsar', () => {
    for (const aprobadoEnMs of [VENCE + 1000, null]) {
      expect(
        decidirPago(
          entrada('PENDIENTE_PAGO', 'approved', { ahoraMs: AHORA_VENCIDO, aprobadoEnMs }),
        ),
      ).toEqual({ tipo: 'REEMBOLSAR', causa: 'VENCIDO_AL_APROBAR', expirarAntes: true });
    }
  });

  it('rechazado o cancelado: PENDIENTE_PAGO → RECHAZADO_PAGO; no revierte un pedido pagado', () => {
    for (const status of ['rejected', 'cancelled'] as const) {
      expect(decidirPago(entrada('PENDIENTE_PAGO', status))).toEqual({
        tipo: 'RECHAZAR',
        nuevoEstado: 'RECHAZADO_PAGO',
      });
      expect(decidirPago(entrada('RECHAZADO_PAGO', status))).toEqual({ tipo: 'NADA' });
      expect(decidirPago(entrada('PAGADO', status))).toEqual({ tipo: 'NADA' });
      expect(decidirPago(entrada('EXPIRADO', status))).toEqual({ tipo: 'NADA' });
    }
  });

  it('pendiente o en proceso: se registra sin cambiar de estado; tras un rechazo reabre el pago', () => {
    for (const status of ['pending', 'in_process', 'authorized'] as const) {
      expect(decidirPago(entrada('PENDIENTE_PAGO', status))).toEqual({ tipo: 'REGISTRAR' });
      expect(decidirPago(entrada('RECHAZADO_PAGO', status))).toEqual({
        tipo: 'REABRIR',
        nuevoEstado: 'PENDIENTE_PAGO',
      });
      expect(decidirPago(entrada('PAGADO', status))).toEqual({ tipo: 'NADA' });
    }
  });

  it('FR-011 un pago no aprobado en un pedido vencido expira el pedido', () => {
    for (const status of ['pending', 'rejected'] as const) {
      expect(decidirPago(entrada('PENDIENTE_PAGO', status, { ahoraMs: AHORA_VENCIDO }))).toEqual({
        tipo: 'EXPIRAR',
      });
    }
  });

  it('NO_APLICA: un pago aprobado es una incidencia (nunca se cobró este pedido)', () => {
    expect(decidirPago(entrada('NO_APLICA', 'approved'))).toEqual({
      tipo: 'INCIDENCIA',
      motivo: 'SIN_COBRO',
    });
    expect(decidirPago(entrada('NO_APLICA', 'rejected'))).toEqual({ tipo: 'NADA' });
  });

  it('estados del proveedor que no gestionamos (refunded, charged_back…) no cambian nada', () => {
    for (const status of ['refunded', 'charged_back', 'in_mediation', 'desconocido'] as const) {
      expect(decidirPago(entrada('PAGADO', status))).toEqual({ tipo: 'NADA' });
      expect(decidirPago(entrada('PENDIENTE_PAGO', status))).toEqual({ tipo: 'NADA' });
    }
  });
});

describe('estadoTrasReembolso', () => {
  it('FR-015 reembolso parcial → REEMBOLSADO_PARCIAL; total → REEMBOLSADO; expirado → REEMBOLSADO', () => {
    expect(estadoTrasReembolso('PAGADO', 1200, 3500)).toBe('REEMBOLSADO_PARCIAL');
    expect(estadoTrasReembolso('REEMBOLSADO_PARCIAL', 3500, 3500)).toBe('REEMBOLSADO');
    expect(estadoTrasReembolso('PAGADO', 3500, 3500)).toBe('REEMBOLSADO');
    expect(estadoTrasReembolso('EXPIRADO', 3500, 3500)).toBe('REEMBOLSADO');
  });
});
