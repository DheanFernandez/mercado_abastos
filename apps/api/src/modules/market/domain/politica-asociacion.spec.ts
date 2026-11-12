import type { EstadoCuenta, EstadoPuesto, Rol } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { decidirAsignacion, type DatosAsignacion } from './politica-asociacion.js';

const MOTIVO = 'Traspaso del puesto a otro familiar';

const usuario = (rol: Rol = 'COMERCIANTE', estado: EstadoCuenta = 'ACTIVA', id = 'nuevo') => ({
  id,
  rol,
  estado,
});
const puesto = (comercianteId: string | null, estado: EstadoPuesto = 'INACTIVO') => ({
  comercianteId,
  estado,
});

function error(datos: DatosAsignacion): ErrorDominio {
  try {
    decidirAsignacion(datos);
  } catch (e) {
    if (e instanceof ErrorDominio) return e;
    throw e;
  }
  throw new Error('no lanzó');
}

describe('política de asociación puesto–comerciante (FR-011 a FR-015)', () => {
  it.each(['ACTIVA', 'PENDIENTE_ACTIVACION'] as EstadoCuenta[])(
    'FR-012 asociar a un puesto sin comerciante un COMERCIANTE con la cuenta %s, con o sin motivo',
    (estado) => {
      for (const motivo of [null, MOTIVO]) {
        expect(
          decidirAsignacion({
            puesto: puesto(null),
            usuario: usuario('COMERCIANTE', estado),
            motivo,
          }),
        ).toEqual({ tipo: 'ASOCIAR', cerrarTienda: false, pasarAInactivo: false });
      }
    },
  );

  it.each(['CLIENTE', 'REPARTIDOR', 'ADMIN'] as Rol[])(
    'FR-012 asociar un usuario con rol %s se rechaza con USUARIO_NO_COMERCIANTE',
    (rol) => {
      const e = error({ puesto: puesto(null), usuario: usuario(rol), motivo: null });
      expect(e.codigo).toBe('OPERACION_NO_PERMITIDA');
      expect(e.details).toEqual({ regla: 'USUARIO_NO_COMERCIANTE' });
    },
  );

  it('FR-012 asociar o reasignar a un comerciante con la cuenta suspendida se rechaza con COMERCIANTE_SUSPENDIDO', () => {
    for (const p of [puesto(null), puesto('anterior', 'ACTIVO')]) {
      const e = error({ puesto: p, usuario: usuario('COMERCIANTE', 'SUSPENDIDA'), motivo: MOTIVO });
      expect(e.codigo).toBe('OPERACION_NO_PERMITIDA');
      expect(e.details).toEqual({ regla: 'COMERCIANTE_SUSPENDIDO' });
    }
  });

  it('FR-012 un usuario que no es comerciante se rechaza por su rol aunque además esté suspendido', () => {
    const e = error({
      puesto: puesto(null),
      usuario: usuario('CLIENTE', 'SUSPENDIDA'),
      motivo: null,
    });
    expect(e.details).toEqual({ regla: 'USUARIO_NO_COMERCIANTE' });
  });

  it('FR-012 asociar al mismo comerciante que ya tiene el puesto se rechaza con MISMO_COMERCIANTE', () => {
    const e = error({ puesto: puesto('nuevo', 'ACTIVO'), usuario: usuario(), motivo: MOTIVO });
    expect(e.details).toEqual({ regla: 'MISMO_COMERCIANTE' });
  });

  it('FR-015 asociar sin motivo un puesto que ya tiene otro comerciante se rechaza con PUESTO_CON_COMERCIANTE (la asociación simultánea que llegó tarde)', () => {
    const e = error({ puesto: puesto('anterior', 'ACTIVO'), usuario: usuario(), motivo: null });
    expect(e.codigo).toBe('OPERACION_NO_PERMITIDA');
    expect(e.details).toEqual({ regla: 'PUESTO_CON_COMERCIANTE' });
  });

  it.each(['ACTIVO', 'INACTIVO', 'SUSPENDIDO'] as EstadoPuesto[])(
    'FR-014 reasignar un puesto %s con motivo cierra la tienda sin cambiar el estado',
    (estado) => {
      expect(
        decidirAsignacion({
          puesto: puesto('anterior', estado),
          usuario: usuario(),
          motivo: MOTIVO,
        }),
      ).toEqual({ tipo: 'REASIGNAR', cerrarTienda: true, pasarAInactivo: false });
    },
  );

  it.each([
    ['ACTIVO', true],
    ['INACTIVO', false],
    ['SUSPENDIDO', false],
  ] as [EstadoPuesto, boolean][])(
    'FR-014 quitar el comerciante de un puesto %s cierra la tienda (pasa a INACTIVO: %s)',
    (estado, pasarAInactivo) => {
      expect(
        decidirAsignacion({ puesto: puesto('anterior', estado), usuario: null, motivo: MOTIVO }),
      ).toEqual({ tipo: 'QUITAR', cerrarTienda: true, pasarAInactivo });
    },
  );

  it('FR-014 quitar exige motivo (VALIDACION en el campo reason)', () => {
    for (const motivo of [null, '   ']) {
      const e = error({ puesto: puesto('anterior', 'ACTIVO'), usuario: null, motivo });
      expect(e.codigo).toBe('VALIDACION');
      expect(e.details).toEqual({ campos: [{ campo: 'reason', mensaje: expect.any(String) }] });
    }
  });

  it('FR-014 quitar en un puesto sin comerciante se rechaza con PUESTO_SIN_COMERCIANTE', () => {
    const e = error({ puesto: puesto(null), usuario: null, motivo: MOTIVO });
    expect(e.codigo).toBe('OPERACION_NO_PERMITIDA');
    expect(e.details).toEqual({ regla: 'PUESTO_SIN_COMERCIANTE' });
  });
});
