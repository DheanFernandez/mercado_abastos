import type { EstadoCuenta, EstadoPuesto } from '@mercado/shared';
import { abiertaEfectiva, motivoCerrada, type SituacionTienda } from './tienda.js';

const ABIERTA: SituacionTienda = {
  marcadaAbierta: true,
  estadoPuesto: 'ACTIVO',
  tieneComerciante: true,
  estadoCuenta: 'ACTIVA',
};

describe('tienda: cuenta como abierta (FR-022, research R6)', () => {
  it('FR-022 solo cuenta como abierta si está marcada, el puesto está ACTIVO y la cuenta del comerciante está ACTIVA', () => {
    expect(abiertaEfectiva(ABIERTA)).toBe(true);
    expect(motivoCerrada(ABIERTA)).toBeNull();
  });

  const CASOS: [string, Partial<SituacionTienda>, string][] = [
    ['marcada cerrada', { marcadaAbierta: false }, 'MARCADA_CERRADA'],
    ['puesto INACTIVO', { estadoPuesto: 'INACTIVO' as EstadoPuesto }, 'PUESTO_INACTIVO'],
    ['puesto SUSPENDIDO', { estadoPuesto: 'SUSPENDIDO' as EstadoPuesto }, 'PUESTO_SUSPENDIDO'],
    [
      'sin comerciante',
      { estadoPuesto: 'INACTIVO' as EstadoPuesto, tieneComerciante: false, estadoCuenta: null },
      'SIN_COMERCIANTE',
    ],
    ['cuenta suspendida', { estadoCuenta: 'SUSPENDIDA' as EstadoCuenta }, 'COMERCIANTE_SUSPENDIDO'],
    [
      'cuenta pendiente de activación',
      { estadoCuenta: 'PENDIENTE_ACTIVACION' as EstadoCuenta },
      'COMERCIANTE_PENDIENTE',
    ],
  ];

  it.each(CASOS)('FR-022 %s → no cuenta como abierta (%s)', (_nombre, cambio, motivo) => {
    const situacion = { ...ABIERTA, ...cambio };
    expect(abiertaEfectiva(situacion)).toBe(false);
    expect(motivoCerrada(situacion)).toBe(motivo);
  });

  it('FR-022 los motivos del puesto prevalecen sobre los de la cuenta, y los de la cuenta sobre "marcada cerrada"', () => {
    expect(
      motivoCerrada({ ...ABIERTA, estadoPuesto: 'SUSPENDIDO', estadoCuenta: 'SUSPENDIDA' }),
    ).toBe('PUESTO_SUSPENDIDO');
    expect(motivoCerrada({ ...ABIERTA, marcadaAbierta: false, estadoCuenta: 'SUSPENDIDA' })).toBe(
      'COMERCIANTE_SUSPENDIDO',
    );
  });
});
