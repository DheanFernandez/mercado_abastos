import { ROLES, type Rol } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { quitaAdminActivo, validarCambioRol } from './politica-rol.js';

const GESTIONABLES: Rol[] = ['COMERCIANTE', 'REPARTIDOR', 'ADMIN'];

function errorDe(trabajo: () => unknown): ErrorDominio {
  try {
    trabajo();
  } catch (error) {
    if (error instanceof ErrorDominio) return error;
    throw error;
  }
  throw new Error('no lanzó');
}

describe('política de cambio de rol', () => {
  it('FR-024 el rol solo cambia entre COMERCIANTE, REPARTIDOR y ADMIN', () => {
    for (const rolActual of GESTIONABLES) {
      for (const rolNuevo of GESTIONABLES) {
        expect(
          validarCambioRol({ actorId: 'admin', usuarioId: 'u1', rolActual, rolNuevo }),
          `${rolActual} → ${rolNuevo}`,
        ).toEqual({ cambia: rolActual !== rolNuevo });
      }
    }
  });

  it('FR-024 nunca desde ni hacia CLIENTE', () => {
    for (const rol of ROLES) {
      const desde = errorDe(() =>
        validarCambioRol({
          actorId: 'admin',
          usuarioId: 'u1',
          rolActual: 'CLIENTE',
          rolNuevo: rol,
        }),
      );
      expect(desde.codigo, `CLIENTE → ${rol}`).toBe('OPERACION_NO_PERMITIDA');

      if (rol === 'CLIENTE') continue;
      const hacia = errorDe(() =>
        validarCambioRol({
          actorId: 'admin',
          usuarioId: 'u1',
          rolActual: rol,
          rolNuevo: 'CLIENTE',
        }),
      );
      expect(hacia.codigo, `${rol} → CLIENTE`).toBe('OPERACION_NO_PERMITIDA');
    }
  });

  it('FR-024 un admin no cambia su propio rol', () => {
    const error = errorDe(() =>
      validarCambioRol({
        actorId: 'admin',
        usuarioId: 'admin',
        rolActual: 'ADMIN',
        rolNuevo: 'COMERCIANTE',
      }),
    );
    expect(error.codigo).toBe('OPERACION_NO_PERMITIDA');
    expect(error.message).toMatch(/propio rol/);
  });

  it('FR-024 quitar el rol ADMIN a un admin ACTIVA exige otro admin activo', () => {
    // Solo degradar a un admin ACTIVA reduce los admins activos (research R11b).
    expect(quitaAdminActivo({ rol: 'ADMIN', estado: 'ACTIVA' }, 'COMERCIANTE')).toBe(true);
    expect(quitaAdminActivo({ rol: 'ADMIN', estado: 'ACTIVA' }, 'REPARTIDOR')).toBe(true);
    expect(quitaAdminActivo({ rol: 'ADMIN', estado: 'ACTIVA' }, 'ADMIN')).toBe(false);
    expect(quitaAdminActivo({ rol: 'ADMIN', estado: 'SUSPENDIDA' }, 'COMERCIANTE')).toBe(false);
    expect(quitaAdminActivo({ rol: 'ADMIN', estado: 'PENDIENTE_ACTIVACION' }, 'REPARTIDOR')).toBe(
      false,
    );
    expect(quitaAdminActivo({ rol: 'COMERCIANTE', estado: 'ACTIVA' }, 'ADMIN')).toBe(false);

    const datos = {
      actorId: 'admin',
      usuarioId: 'u1',
      rolActual: 'ADMIN',
      rolNuevo: 'COMERCIANTE',
    } as const;
    const error = errorDe(() => validarCambioRol({ ...datos, otrosAdminsActivos: 0 }));
    expect(error.codigo).toBe('OPERACION_NO_PERMITIDA');
    expect(error.message).toMatch(/último admin activo/);
    expect(validarCambioRol({ ...datos, otrosAdminsActivos: 1 })).toEqual({ cambia: true });
    expect(validarCambioRol({ ...datos, otrosAdminsActivos: null })).toEqual({ cambia: true });
  });
});
