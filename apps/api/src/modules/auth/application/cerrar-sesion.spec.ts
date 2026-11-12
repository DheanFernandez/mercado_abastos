import type { RefreshEncontrado } from './ports/sesiones.repository.js';
import { CerrarSesionUseCase } from './cerrar-sesion.use-case.js';
import { RevocarSesiones } from './revocar-sesiones.service.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const SID = '6f1c2c8e-3f7a-4b5e-9a10-2d3e4f5a6b7c';

const hallado = {
  tokenId: 't1',
  rotadoEn: null,
  sesion: {
    id: SID,
    usuarioId: 'u1',
    creadaEn: AHORA,
    ultimaActividadEn: AHORA,
    inactividadSegundos: 604800,
    venceEn: AHORA,
    revocadaEn: null,
    motivoRevocacion: null,
  },
  usuario: { id: 'u1', rol: 'REPARTIDOR' as const, estado: 'ACTIVA' as const },
} satisfies RefreshEncontrado;

function preparar() {
  const sesiones = {
    crear: vi.fn(),
    buscarConUsuario: vi.fn(),
    tocarActividad: vi.fn(),
    revocar: vi.fn().mockResolvedValue(true),
    revocarTodas: vi.fn(),
    buscarPorRefresh: vi.fn().mockResolvedValue(hallado),
    rotarRefresh: vi.fn(),
    registrarActividad: vi.fn(),
  };
  const cache = { marcar: vi.fn(), consultar: vi.fn(), borrar: vi.fn().mockResolvedValue(true) };
  const tokens = {
    firmar: vi.fn(),
    verificar: vi.fn().mockResolvedValue({ usuarioId: 'u1', sesionId: SID, rol: 'REPARTIDOR' }),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const transacciones = { ejecutar: vi.fn(async (trabajo: (tx: never) => unknown) => trabajo(TX)) };
  const reloj = { ahora: () => AHORA };
  const revocar = new RevocarSesiones(sesiones, cache, reloj);
  const casoDeUso = new CerrarSesionUseCase(
    transacciones as never,
    sesiones,
    tokens,
    auditoria,
    revocar,
  );
  return { casoDeUso, sesiones, cache, tokens, auditoria };
}

const logout = {
  accion: 'LOGOUT',
  actorId: 'u1',
  actorRol: 'REPARTIDOR',
  entidadTipo: 'SESION',
  entidadId: SID,
  resultado: 'OK',
  detalles: { sesionId: SID },
  ip: '181.65.10.20',
  requestId: 'req-1',
};

describe('CerrarSesionUseCase', () => {
  it('FR-013 logout revoca solo la sesión actual con LOGOUT y audita LOGOUT', async () => {
    const { casoDeUso, sesiones, auditoria, cache } = preparar();

    await casoDeUso.ejecutar({ refreshToken: 'rt' }, ctx);

    expect(sesiones.buscarPorRefresh).toHaveBeenCalledWith('rt');
    expect(sesiones.revocar).toHaveBeenCalledWith(SID, 'LOGOUT', AHORA, TX);
    expect(auditoria.registrar).toHaveBeenCalledWith(logout, TX);
    expect(cache.borrar).toHaveBeenCalledWith([SID]);
  });

  it('FR-013 sin cookie usa el sid del access token', async () => {
    const { casoDeUso, sesiones, tokens, auditoria } = preparar();

    await casoDeUso.ejecutar({ accessToken: 'jwt' }, ctx);

    expect(tokens.verificar).toHaveBeenCalledWith('jwt');
    expect(sesiones.buscarPorRefresh).not.toHaveBeenCalled();
    expect(sesiones.revocar).toHaveBeenCalledWith(SID, 'LOGOUT', AHORA, TX);
    expect(auditoria.registrar).toHaveBeenCalledWith(logout, TX);
  });

  it('FR-014 las demás sesiones siguen', async () => {
    const { casoDeUso, sesiones } = preparar();

    await casoDeUso.ejecutar({ refreshToken: 'rt' }, ctx);

    expect(sesiones.revocarTodas).not.toHaveBeenCalled();
    expect(sesiones.revocar).toHaveBeenCalledTimes(1);
  });

  it('FR-013 es idempotente: sin credenciales o con una sesión ya cerrada no revoca ni audita', async () => {
    const sinNada = preparar();
    await sinNada.casoDeUso.ejecutar({}, ctx);
    expect(sinNada.sesiones.revocar).not.toHaveBeenCalled();

    const yaCerrada = preparar();
    yaCerrada.sesiones.revocar.mockResolvedValueOnce(false);
    await yaCerrada.casoDeUso.ejecutar({ refreshToken: 'rt' }, ctx);
    expect(yaCerrada.auditoria.registrar).not.toHaveBeenCalled();

    const desconocida = preparar();
    desconocida.sesiones.buscarPorRefresh.mockResolvedValueOnce(null);
    desconocida.tokens.verificar.mockResolvedValueOnce(null);
    await desconocida.casoDeUso.ejecutar({ refreshToken: 'x', accessToken: 'y' }, ctx);
    expect(desconocida.sesiones.revocar).not.toHaveBeenCalled();
  });
});
