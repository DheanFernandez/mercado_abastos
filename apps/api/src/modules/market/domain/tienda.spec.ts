import type { EstadoCuenta, EstadoPuesto } from '@mercado/shared';
import { DIAS_SEMANA, type Horario } from '@mercado/shared';
import {
  abiertaEfectiva,
  capacidadesTienda,
  diferenciaTienda,
  motivoCerrada,
  verificarEscrituraTienda,
  type SituacionTienda,
} from './tienda.js';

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

describe('tienda: qué puede hacer el comerciante según el estado del puesto (FR-021)', () => {
  // [estado, editar, abrir, cerrar] → null si se permite, o la regla con la que se rechaza.
  const TABLA: [EstadoPuesto, string | null, string | null, string | null][] = [
    ['ACTIVO', null, null, null],
    ['INACTIVO', null, 'PUESTO_NO_ACTIVO', null],
    ['SUSPENDIDO', 'PUESTO_SUSPENDIDO', 'PUESTO_SUSPENDIDO', 'PUESTO_SUSPENDIDO'],
  ];

  it.each(TABLA)(
    'FR-021 puesto %s: editar → %s, abrir → %s, cerrar → %s (null = permitido)',
    (estado, editar, abrir, cerrar) => {
      for (const [operacion, esperado] of [
        ['EDITAR', editar],
        ['ABRIR', abrir],
        ['CERRAR', cerrar],
      ] as const) {
        if (esperado === null) {
          expect(() => verificarEscrituraTienda(estado, operacion), operacion).not.toThrow();
        } else {
          expect(() => verificarEscrituraTienda(estado, operacion), operacion).toThrow(
            expect.objectContaining({
              codigo: 'OPERACION_NO_PERMITIDA',
              details: { regla: esperado },
            }),
          );
        }
      }
    },
  );

  it('FR-021 canEditStore es falso solo con el puesto SUSPENDIDO y canOpenStore solo es verdadero con el puesto ACTIVO', () => {
    expect(capacidadesTienda('ACTIVO')).toEqual({ puedeEditar: true, puedeAbrir: true });
    expect(capacidadesTienda('INACTIVO')).toEqual({ puedeEditar: true, puedeAbrir: false });
    expect(capacidadesTienda('SUSPENDIDO')).toEqual({ puedeEditar: false, puedeAbrir: false });
  });
});

describe('tienda: diferencia para TIENDA_EDITADA (FR-029)', () => {
  const semana = (): Horario => DIAS_SEMANA.map((day) => ({ day, closed: true as const }));
  const base = { nombre: 'Puesto C-01', descripcion: null, horario: semana() };

  it('FR-029 solo incluye los campos que cambian', () => {
    expect(diferenciaTienda(base, { ...base, nombre: 'Carnes Rosa' })).toEqual({
      name: { antes: 'Puesto C-01', despues: 'Carnes Rosa' },
    });
    expect(diferenciaTienda(base, { ...base, descripcion: 'Res y cerdo' })).toEqual({
      description: { antes: null, despues: 'Res y cerdo' },
    });
    expect(diferenciaTienda(base, { ...base })).toEqual({});
  });

  it('FR-029 si el horario cambia, guarda el anterior y el nuevo completos', () => {
    const nuevo = semana();
    nuevo[0] = { day: 'LUNES', closed: false, opensAt: '06:00', closesAt: '14:00' };
    expect(diferenciaTienda(base, { ...base, horario: nuevo })).toEqual({
      hours: { antes: base.horario, despues: nuevo },
    });
  });
});
