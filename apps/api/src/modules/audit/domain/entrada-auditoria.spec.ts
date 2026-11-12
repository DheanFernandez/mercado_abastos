import { crearEntradaAuditoria } from './entrada-auditoria.js';
import { sanearDetalles } from './sanear-detalles.js';

const base = {
  accion: 'LOGIN_FALLIDO',
  entidadTipo: 'EMAIL',
  entidadId: 'ana@mail.com',
  resultado: 'RECHAZADO',
} as const;

describe('entrada de auditoría', () => {
  it('FR-037 el saneo elimina password, token, refreshToken, cookie y authorization en cualquier nivel de details', () => {
    const saneado = sanearDetalles({
      causa: 'CREDENCIALES',
      password: 'clave-secreta',
      token: 'abc',
      refreshToken: 'def',
      cookie: '__Secure-mr_rt=xyz',
      Authorization: 'Bearer jwt',
      cabeceras: { authorization: 'Bearer jwt', 'set-cookie': 'a=b', 'user-agent': 'Firefox' },
      cambios: {
        name: { antes: 'Ana', despues: 'Ana María' },
        newPassword: 'otra-clave',
        current_password: 'vieja',
      },
      lista: [{ refresh_token: 'r', ok: 1 }, 'texto'],
    });

    expect(saneado).toEqual({
      causa: 'CREDENCIALES',
      cabeceras: { 'user-agent': 'Firefox' },
      cambios: { name: { antes: 'Ana', despues: 'Ana María' } },
      lista: [{ ok: 1 }, 'texto'],
    });
    expect(JSON.stringify(saneado)).not.toMatch(/clave|Bearer|xyz|vieja/);
  });

  it('FR-035 una entrada exige acción, tipo y id de entidad y resultado OK o RECHAZADO', () => {
    expect(() => crearEntradaAuditoria({ ...base, accion: 'BORRAR_TODO' as never })).toThrow(
      /acción/,
    );
    expect(() => crearEntradaAuditoria({ ...base, entidadTipo: '' })).toThrow(/tipo de entidad/);
    expect(() => crearEntradaAuditoria({ ...base, entidadId: '  ' })).toThrow(/id de entidad/);
    expect(() => crearEntradaAuditoria({ ...base, resultado: 'QUIZAS' as never })).toThrow(
      /resultado/,
    );
  });

  it('FR-035 acepta actor vacío para un visitante', () => {
    const entrada = crearEntradaAuditoria({
      ...base,
      detalles: { causa: 'CREDENCIALES' },
      ip: '181.65.10.20',
      requestId: 'req-1',
    });

    expect(entrada).toEqual({
      actorId: null,
      actorRol: null,
      accion: 'LOGIN_FALLIDO',
      entidadTipo: 'EMAIL',
      entidadId: 'ana@mail.com',
      resultado: 'RECHAZADO',
      detalles: { causa: 'CREDENCIALES' },
      ip: '181.65.10.20',
      requestId: 'req-1',
    });
  });

  it('FR-037 una entrada con un secreto en detalles se rechaza en vez de guardarse', () => {
    expect(() =>
      crearEntradaAuditoria({ ...base, detalles: { causa: 'CREDENCIALES', password: 'x' } }),
    ).toThrow(/secreto: password/);
  });

  it('FR-035 conserva el actor y su rol cuando existen', () => {
    const entrada = crearEntradaAuditoria({
      ...base,
      accion: 'LOGIN_OK',
      entidadTipo: 'USUARIO',
      entidadId: '0b5d8f0e-1d1c-4c63-9c55-1f5a7b9f1a11',
      resultado: 'OK',
      actorId: '0b5d8f0e-1d1c-4c63-9c55-1f5a7b9f1a11',
      actorRol: 'CLIENTE',
    });

    expect(entrada).toMatchObject({ actorRol: 'CLIENTE', detalles: {} });
  });
});
