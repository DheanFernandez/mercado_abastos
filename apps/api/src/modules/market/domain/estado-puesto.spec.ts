import type { EstadoPuesto } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { validarTransicion } from './estado-puesto.js';

const MOTIVO = 'Reclamo grave de un cliente';

function error(fn: () => unknown): ErrorDominio {
  try {
    fn();
  } catch (e) {
    if (e instanceof ErrorDominio) return e;
    throw e;
  }
  throw new Error('no lanzó');
}

describe('máquina de estados del puesto (FR-006, research R8)', () => {
  // [desde, hacia, motivo obligatorio, exige comerciante, cierra la tienda]
  const PERMITIDAS: [EstadoPuesto, EstadoPuesto, boolean, boolean, boolean][] = [
    ['ACTIVO', 'INACTIVO', false, false, true],
    ['ACTIVO', 'SUSPENDIDO', true, false, true],
    ['INACTIVO', 'ACTIVO', false, true, false],
    ['INACTIVO', 'SUSPENDIDO', true, false, true],
    ['SUSPENDIDO', 'ACTIVO', true, true, false],
    ['SUSPENDIDO', 'INACTIVO', true, false, true],
  ];

  it.each(PERMITIDAS)(
    'FR-006 %s → %s se permite (motivo obligatorio: %s; exige comerciante: %s; cierra la tienda: %s)',
    (actual, nuevo, motivoObligatorio, exigeComerciante, cierra) => {
      expect(validarTransicion({ actual, nuevo, tieneComerciante: true, motivo: MOTIVO })).toEqual({
        cerrarTienda: cierra,
      });
      if (!motivoObligatorio) {
        expect(validarTransicion({ actual, nuevo, tieneComerciante: true, motivo: null })).toEqual({
          cerrarTienda: cierra,
        });
      } else {
        const e = error(() =>
          validarTransicion({ actual, nuevo, tieneComerciante: true, motivo: null }),
        );
        expect(e.codigo).toBe('TRANSICION_INVALIDA');
        expect(e.message).toMatch(/motivo/i);
      }
      if (exigeComerciante) {
        const e = error(() =>
          validarTransicion({ actual, nuevo, tieneComerciante: false, motivo: MOTIVO }),
        );
        expect(e.codigo).toBe('OPERACION_NO_PERMITIDA');
        expect(e.details).toEqual({ regla: 'PUESTO_SIN_COMERCIANTE' });
      }
    },
  );

  it.each(['ACTIVO', 'INACTIVO', 'SUSPENDIDO'] as EstadoPuesto[])(
    'FR-006 %s → el mismo estado se rechaza con TRANSICION_INVALIDA',
    (estado) => {
      const e = error(() =>
        validarTransicion({
          actual: estado,
          nuevo: estado,
          tieneComerciante: true,
          motivo: MOTIVO,
        }),
      );
      expect(e.codigo).toBe('TRANSICION_INVALIDA');
    },
  );

  it('FR-006 un motivo de solo espacios cuenta como ausente', () => {
    const e = error(() =>
      validarTransicion({
        actual: 'ACTIVO',
        nuevo: 'SUSPENDIDO',
        tieneComerciante: true,
        motivo: '   ',
      }),
    );
    expect(e.codigo).toBe('TRANSICION_INVALIDA');
  });
});
