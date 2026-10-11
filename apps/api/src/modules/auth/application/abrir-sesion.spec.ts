import type { AppConfig } from '../../../config/env.schema.js';
import type { Usuario } from '../domain/usuario.js';
import { AbrirSesion } from './abrir-sesion.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const config = {
  AUTH_IDLE_ADMIN_SECONDS: 1800,
  AUTH_IDLE_DEFAULT_SECONDS: 604800,
  AUTH_SESSION_MAX_SECONDS: 2592000,
} as AppConfig;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };

const usuario = (rol: Usuario['rol']): Usuario => ({
  id: 'u1',
  email: 'ana@mail.com',
  nombre: 'Ana',
  telefono: '987654321',
  rol,
  estado: 'ACTIVA',
  passwordHash: 'h',
  creadoVia: rol === 'CLIENTE' ? 'AUTORREGISTRO' : 'SEED',
  creadoPor: null,
  creadoEn: AHORA,
  activadoEn: AHORA,
  contrasenaCambiadaEn: null,
});

function preparar() {
  const sesiones = {
    crear: vi.fn().mockResolvedValue(undefined),
    buscarConUsuario: vi.fn(),
    tocarActividad: vi.fn(),
    revocar: vi.fn(),
    revocarTodas: vi.fn(),
    buscarPorRefresh: vi.fn(),
    rotarRefresh: vi.fn(),
    registrarActividad: vi.fn(),
  };
  const tokens = {
    firmar: vi.fn().mockResolvedValue({ token: 'jwt', expiraEnSegundos: 900 }),
    verificar: vi.fn(),
  };
  const cache = {
    marcar: vi.fn().mockResolvedValue(undefined),
    consultar: vi.fn(),
    borrar: vi.fn(),
  };
  const abrir = new AbrirSesion(config, sesiones, tokens, cache, { ahora: () => AHORA });
  return { abrir, sesiones, tokens, cache };
}

describe('AbrirSesion', () => {
  it('FR-015 fija la inactividad según el rol y el vencimiento a 30 días', async () => {
    const { abrir, sesiones } = preparar();

    await abrir.abrir(usuario('ADMIN'), ctx, TX);
    await abrir.abrir(usuario('CLIENTE'), ctx, TX);

    const [admin, cliente] = sesiones.crear.mock.calls.map(([datos]) => datos.sesion);
    expect(admin.inactividadSegundos).toBe(1800);
    expect(cliente.inactividadSegundos).toBe(604800);
    expect(cliente.venceEn).toEqual(new Date(AHORA.getTime() + 2592000 * 1000));
  });

  it('R2 crea la sesión con un refresh token opaco en la transacción y firma un JWT con su sid', async () => {
    const { abrir, sesiones, tokens } = preparar();

    const resultado = await abrir.abrir(usuario('CLIENTE'), ctx, TX);

    const [datos, tx] = sesiones.crear.mock.calls[0]!;
    expect(tx).toBe(TX);
    expect(datos).toMatchObject({ ip: '181.65.10.20', userAgent: 'Firefox' });
    expect(datos.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(datos.sesion.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(tokens.firmar).toHaveBeenCalledWith({
      usuarioId: 'u1',
      sesionId: datos.sesion.id,
      rol: 'CLIENTE',
    });
    expect(resultado).toMatchObject({
      accessToken: 'jwt',
      expiraEnSegundos: 900,
      refreshToken: datos.refreshToken,
      sesionId: datos.sesion.id,
      venceEn: datos.sesion.venceEn,
    });
  });

  it('R2 marcar escribe la marca sess:{sid} en la caché', async () => {
    const { abrir, cache } = preparar();

    await abrir.marcar('s1');

    expect(cache.marcar).toHaveBeenCalledWith('s1');
  });
});
