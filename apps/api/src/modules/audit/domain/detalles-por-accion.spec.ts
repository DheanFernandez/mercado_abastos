import { ACCIONES_AUDITORIA } from '@mercado/shared';
import { DETALLES_POR_ACCION, validarDetalles } from './detalles-por-accion.js';
import { EntradaAuditoriaInvalida } from './entrada-auditoria.js';

const UUID = '0b5d8f0e-1d1c-4c63-9c55-1f5a7b9f1a11';

// Un ejemplo válido de details por acción (data-model.md, audit_log).
const VALIDOS = {
  REGISTRO: {},
  LOGIN_OK: { sesionId: UUID },
  LOGIN_FALLIDO: { causa: 'CREDENCIALES' },
  LOGOUT: { sesionId: UUID },
  REFRESH_REUSO_DETECTADO: { sesionId: UUID },
  RECUPERACION_SOLICITADA: { correo: 'ENCOLADO' },
  RECUPERACION_USADA: { sesionesCerradas: 2 },
  CONTRASENA_CAMBIADA: { causa: 'CONTRASENA_ACTUAL' },
  USUARIO_CREADO: { rol: 'COMERCIANTE', via: 'admin', correo: 'NO_ENCOLADO' },
  ACTIVACION_ENVIADA: { correo: 'ENCOLADO', enviadoA: 'ana@mail.com' },
  ACTIVACION_REENVIADA: { correo: 'ENCOLADO', enviadoA: 'ana@mail.com' },
  CUENTA_ACTIVADA: { sesionId: UUID },
  USUARIO_CORREGIDO: { cambios: { name: { antes: 'Ana', despues: 'Ana María' } } },
  ROL_CAMBIADO: { rolAnterior: 'COMERCIANTE', rolNuevo: 'ADMIN', sesionesCerradas: 1 },
  CUENTA_SUSPENDIDA: { motivo: 'Fraude reportado', sesionesCerradas: 3 },
  CUENTA_REACTIVADA: { motivo: 'Aclarado con el puesto', estadoNuevo: 'ACTIVA' },
  ACCESO_DENEGADO: { metodo: 'GET', ruta: '/api/v1/users', rolesPermitidos: ['ADMIN'] },
} as const;

// Detalles que deben rechazarse por su forma.
const INVALIDOS: [keyof typeof VALIDOS, Record<string, unknown>][] = [
  ['LOGIN_FALLIDO', {}],
  ['LOGIN_FALLIDO', { causa: 'OTRA' }],
  ['CUENTA_SUSPENDIDA', {}],
  ['CUENTA_SUSPENDIDA', { motivo: 'abc' }],
  ['CUENTA_REACTIVADA', { motivo: 'Aclarado con el puesto', estadoNuevo: 'BORRADA' }],
  ['ROL_CAMBIADO', { rolAnterior: 'COMERCIANTE' }],
  ['USUARIO_CORREGIDO', { cambios: { role: { antes: 'CLIENTE', despues: 'ADMIN' } } }],
  ['USUARIO_CORREGIDO', { cambios: { name: { antes: 'Ana' } } }],
  ['ACCESO_DENEGADO', { metodo: 'GET', ruta: '/api/v1/users' }],
  ['LOGIN_OK', { sesionId: 'no-es-uuid' }],
  ['REGISTRO', { cualquierCosa: 1 }],
];

describe('details por acción', () => {
  it('FR-035 cada AccionAuditoria valida la forma de sus details (motivo, rolAnterior/rolNuevo, cambios antes/después, causa, email intentado, metodo/ruta)', () => {
    expect(Object.keys(DETALLES_POR_ACCION).sort()).toEqual([...ACCIONES_AUDITORIA].sort());
    for (const accion of ACCIONES_AUDITORIA) {
      expect(validarDetalles(accion, VALIDOS[accion]), accion).toEqual(VALIDOS[accion]);
    }
    for (const [accion, detalles] of INVALIDOS) {
      expect(
        () => validarDetalles(accion, detalles),
        `${accion} ${JSON.stringify(detalles)}`,
      ).toThrow(EntradaAuditoriaInvalida);
    }
  });

  it('FR-037 una clave de secreto en details se rechaza', () => {
    const secretos: [keyof typeof VALIDOS, Record<string, unknown>][] = [
      ['LOGIN_FALLIDO', { causa: 'CREDENCIALES', password: 'clave' }],
      ['LOGIN_OK', { sesionId: UUID, refreshToken: 'abc' }],
      ['ACCESO_DENEGADO', { ...VALIDOS.ACCESO_DENEGADO, Authorization: 'Bearer x' }],
      ['USUARIO_CORREGIDO', { cambios: { name: { antes: 'a', despues: 'b', token: 'x' } } }],
      ['RECUPERACION_SOLICITADA', { correo: 'ENCOLADO', cookie: '__Secure-mr_rt=abc' }],
    ];
    for (const [accion, detalles] of secretos) {
      const error = (() => {
        try {
          validarDetalles(accion, detalles);
        } catch (e) {
          return e as Error;
        }
      })();
      expect(error, accion).toBeInstanceOf(EntradaAuditoriaInvalida);
      expect(error!.message).toContain('secreto');
      // El mensaje nombra la clave pero nunca incluye el valor.
      expect(error!.message).not.toMatch(/clave"|abc|Bearer x|__Secure/);
    }
  });
});
