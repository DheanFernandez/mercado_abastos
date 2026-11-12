import { describe, expect, it } from 'vitest';
import { aCamposDeError } from '../validacion.js';
import { DIAS_SEMANA } from './enums.js';
import {
  aperturaTiendaSchema,
  asignacionSchema,
  cambioEstadoPuestoSchema,
  edicionPuestoSchema,
  edicionSectorSchema,
  filtroPlanoSchema,
  horarioSchema,
  puestoSchema,
  sectorSchema,
  tiendaSchema,
} from './schemas.js';

function campos(schema: { safeParse: (v: unknown) => any }, valor: unknown) {
  const result = schema.safeParse(valor);
  expect(result.success).toBe(false);
  return aCamposDeError(result.error);
}

const semanaCerrada = DIAS_SEMANA.map((day) => ({ day, closed: true as const }));
const UUID = '6f1c1e9e-2f7a-4d3b-9c55-0d5b1f3a7e21';

describe('esquemas de market (spec 002)', () => {
  it('FR-001 nombre de sector de 2 a 50 caracteres, recortado; descripción hasta 200', () => {
    expect(sectorSchema.parse({ name: '  Carnes  ' })).toEqual({ name: 'Carnes' });
    expect(sectorSchema.parse({ name: 'Carnes', description: null }).description).toBeNull();
    expect(campos(sectorSchema, { name: ' A ' })[0]?.campo).toBe('name');
    expect(campos(sectorSchema, { name: 'A'.repeat(51) })[0]?.campo).toBe('name');
    expect(campos(sectorSchema, { name: 'Carnes', description: 'x'.repeat(201) })[0]?.campo).toBe(
      'description',
    );
  });

  it('FR-001 la edición del sector exige al menos un campo', () => {
    expect(edicionSectorSchema.safeParse({}).success).toBe(false);
    expect(edicionSectorSchema.parse({ description: 'Zona norte' })).toEqual({
      description: 'Zona norte',
    });
  });

  it('FR-003 código de 2 a 12 caracteres [A-Za-z0-9-] y número de 1 a 10, normalizados a mayúsculas', () => {
    expect(puestoSchema.parse({ code: ' c-01 ', sectorId: UUID, number: ' 12a ' })).toEqual({
      code: 'C-01',
      sectorId: UUID,
      number: '12A',
    });
    for (const code of ['C', 'C'.repeat(13), 'C 01', 'C_01', 'Ñ1']) {
      expect(campos(puestoSchema, { code, sectorId: UUID, number: '1' })[0]?.campo).toBe('code');
    }
    for (const number of ['', '1'.repeat(11), '1 2']) {
      expect(campos(puestoSchema, { code: 'C-01', sectorId: UUID, number })[0]?.campo).toBe(
        'number',
      );
    }
    expect(campos(puestoSchema, { code: 'C-01', sectorId: 'x', number: '1' })[0]?.campo).toBe(
      'sectorId',
    );
  });

  it('FR-004 la edición del puesto no admite el código y exige al menos un campo', () => {
    expect(campos(edicionPuestoSchema, { code: 'C-02' })[0]?.campo).toBe('code');
    expect(edicionPuestoSchema.safeParse({}).success).toBe(false);
    expect(edicionPuestoSchema.parse({ number: '7b' })).toEqual({ number: '7B' });
  });

  it('FR-006 el cambio de estado lleva estado válido y motivo opcional de 5 a 500 caracteres', () => {
    expect(cambioEstadoPuestoSchema.parse({ status: 'ACTIVO' })).toEqual({ status: 'ACTIVO' });
    expect(
      cambioEstadoPuestoSchema.parse({ status: 'SUSPENDIDO', reason: '  Reclamo grave  ' }).reason,
    ).toBe('Reclamo grave');
    expect(campos(cambioEstadoPuestoSchema, { status: 'CERRADO' })[0]?.campo).toBe('status');
    expect(
      campos(cambioEstadoPuestoSchema, { status: 'SUSPENDIDO', reason: 'mal' })[0]?.campo,
    ).toBe('reason');
  });

  it('FR-014 la asignación lleva un UUID o null y motivo opcional', () => {
    expect(asignacionSchema.parse({ merchantId: UUID })).toEqual({ merchantId: UUID });
    expect(asignacionSchema.parse({ merchantId: null, reason: 'Dejó el puesto' })).toEqual({
      merchantId: null,
      reason: 'Dejó el puesto',
    });
    expect(campos(asignacionSchema, {})[0]?.campo).toBe('merchantId');
    expect(campos(asignacionSchema, { merchantId: 'abc' })[0]?.campo).toBe('merchantId');
  });

  it('FR-020 el horario tiene 7 días en orden LUNES…DOMINGO, con HH:MM válido y apertura antes del cierre', () => {
    expect(horarioSchema.parse(semanaCerrada)).toHaveLength(7);
    const conLunes = [
      { day: 'LUNES', closed: false, opensAt: '06:00', closesAt: '14:00' },
      ...semanaCerrada.slice(1),
    ];
    expect(horarioSchema.parse(conLunes)[0]).toEqual(conLunes[0]);

    expect(horarioSchema.safeParse(semanaCerrada.slice(0, 6)).success).toBe(false);
    expect(horarioSchema.safeParse([...semanaCerrada.slice(1), semanaCerrada[0]]).success).toBe(
      false,
    );
    const horaMala = [
      { day: 'LUNES', closed: false, opensAt: '24:00', closesAt: '25:00' },
      ...semanaCerrada.slice(1),
    ];
    expect(horarioSchema.safeParse(horaMala).success).toBe(false);
  });

  it('FR-020 un tramo invertido o vacío se rechaza con un mensaje que nombra el día', () => {
    for (const [opensAt, closesAt] of [
      ['14:00', '06:00'],
      ['08:00', '08:00'],
    ]) {
      const horario = [
        ...semanaCerrada.slice(0, 2),
        { day: 'MIERCOLES', closed: false, opensAt, closesAt },
        ...semanaCerrada.slice(3),
      ];
      const [error] = campos(tiendaSchema, {
        name: 'Mi tienda',
        description: null,
        hours: horario,
      });
      expect(error?.campo).toBe('hours.2');
      expect(error?.mensaje).toContain('miércoles');
    }
  });

  it('FR-019 nombre de tienda de 2 a 60 caracteres y descripción hasta 500', () => {
    const base = { name: ' Carnes Rosa ', description: '  ', hours: semanaCerrada };
    expect(tiendaSchema.parse(base)).toMatchObject({ name: 'Carnes Rosa', description: null });
    expect(campos(tiendaSchema, { ...base, name: 'A' })[0]?.campo).toBe('name');
    expect(campos(tiendaSchema, { ...base, name: 'A'.repeat(61) })[0]?.campo).toBe('name');
    expect(campos(tiendaSchema, { ...base, description: 'x'.repeat(501) })[0]?.campo).toBe(
      'description',
    );
    expect(campos(tiendaSchema, { ...base, imageUrl: 'x' })[0]?.campo).toBe('imageUrl');
  });

  it('FR-021 abrir o cerrar exige un booleano', () => {
    expect(aperturaTiendaSchema.parse({ isOpen: true })).toEqual({ isOpen: true });
    expect(campos(aperturaTiendaSchema, { isOpen: 'si' })[0]?.campo).toBe('isOpen');
  });

  it('FR-009 los filtros del plano son opcionales y validados', () => {
    expect(filtroPlanoSchema.parse({})).toEqual({});
    expect(filtroPlanoSchema.parse({ status: 'ACTIVO', sectorId: UUID })).toEqual({
      status: 'ACTIVO',
      sectorId: UUID,
    });
    expect(campos(filtroPlanoSchema, { status: 'X' })[0]?.campo).toBe('status');
  });
});
