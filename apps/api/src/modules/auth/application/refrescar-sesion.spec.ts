import type { AppConfig } from '../../../config/env.schema.js';
import { AppException } from '../../../common/http/app-exception.js';
import type { Usuario } from '../domain/usuario.js';
import type { RefreshEncontrado } from './ports/sesiones.repository.js';
import { RefrescarSesionUseCase } from './refrescar-sesion.use-case.js';
import { RevocarSesiones } from './revocar-sesiones.service.js';

const INICIO = new Date('2026-10-01T12:00:00Z');
const AHORA = new Date('2026-10-02T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const config = { AUTH_REFRESH_GRACE_SECONDS: 20 } as AppConfig;
const SID = '6f1c2c8e-3f7a-4b5e-9a10-2d3e4f5a6b7c';

const usuario: Usuario = {
  id: 'u1',
  email: 'ana@mail.com',
  nombre: 'Ana',
  telefono: '987654321',
  rol: 'CLIENTE',
  estado: 'ACTIVA',
  passwordHash: 'h',
  creadoVia: 'AUTORREGISTRO',
  creadoPor: null,
  creadoEn: INICIO,
  activadoEn: INICIO,
  contrasenaCambiadaEn: null,
};

function encontrado(
  cambios: Partial<RefreshEncontrado['sesion']> = {},
  rotadoEn: Date | null = null,
) {
  return {
    tokenId: 't1',
    rotadoEn,
    sesion: {
      id: SID,
      usuarioId: 'u1',
      creadaEn: INICIO,
      ultimaActividadEn: new Date(AHORA.getTime() - 3_600_000),
      inactividadSegundos: 604800,
      venceEn: new Date(INICIO.getTime() + 30 * 86_400_000),
      revocadaEn: null,
      motivoRevocacion: null,
      ...cambios,
    },
    usuario: { id: 'u1', rol: 'CLIENTE' as const, estado: 'ACTIVA' as const },
  } satisfies RefreshEncontrado;
}

function preparar(hallado: RefreshEncontrado | null = encontrado()) {
  const sesiones = {
    crear: vi.fn(),
    buscarConUsuario: vi.fn(),
    tocarActividad: vi.fn(),
    revocar: vi.fn().mockResolvedValue(true),
    revocarTodas: vi.fn(),
    buscarPorRefresh: vi.fn().mockResolvedValue(hallado),
    rotarRefresh: vi.fn().mockResolvedValue(true),
    registrarActividad: vi.fn().mockResolvedValue(undefined),
  };
  const cache = {
    marcar: vi.fn().mockResolvedValue(undefined),
    consultar: vi.fn(),
    borrar: vi.fn().mockResolvedValue(true),
  };
  const reloj = { ahora: () => AHORA };
  const usuarios = {
    buscarPorId: vi.fn().mockResolvedValue(usuario),
    buscarResumenes: vi.fn(),
    buscarPorIdParaActualizar: vi.fn(),
    insertarSiNoExiste: vi.fn(),
    cambiarEstado: vi.fn(),
    bloquearGestionDeEstados: vi.fn(),
    contarAdminsActivos: vi.fn(),
    activar: vi.fn(),
    corregir: vi.fn(),
    restablecerContrasena: vi.fn(),
    cambiarRol: vi.fn(),
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(),
    listar: vi.fn(),
  };
  const tokens = {
    firmar: vi.fn().mockResolvedValue({ token: 'jwt-nuevo', expiraEnSegundos: 900 }),
    verificar: vi.fn(),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const transacciones = { ejecutar: vi.fn(async (trabajo: (tx: never) => unknown) => trabajo(TX)) };
  const revocar = new RevocarSesiones(sesiones, cache, reloj);
  const casoDeUso = new RefrescarSesionUseCase(
    config,
    transacciones as never,
    sesiones,
    usuarios,
    tokens,
    auditoria,
    revocar,
    cache,
    reloj,
  );
  return { casoDeUso, sesiones, cache, tokens, auditoria };
}

async function codigo(promesa: Promise<unknown>) {
  const error = await promesa.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppException);
  return (error as AppException).codigo;
}

describe('RefrescarSesionUseCase', () => {
  it('FR-015 el refresh renueva last_activity_at y rota el token sin extender absolute_expires_at', async () => {
    const { casoDeUso, sesiones, tokens, cache } = preparar();

    const resultado = await casoDeUso.ejecutar('refresh-actual', ctx);

    const [tokenId, sesionId, nuevo, ahora, tx] = sesiones.rotarRefresh.mock.calls[0]!;
    expect([tokenId, sesionId, ahora, tx]).toEqual(['t1', SID, AHORA, TX]);
    expect(nuevo).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(nuevo).not.toBe('refresh-actual');
    expect(sesiones.registrarActividad).toHaveBeenCalledWith(SID, AHORA, TX);
    expect(tokens.firmar).toHaveBeenCalledWith({ usuarioId: 'u1', sesionId: SID, rol: 'CLIENTE' });
    expect(resultado).toMatchObject({
      accessToken: 'jwt-nuevo',
      refreshToken: nuevo,
      sesionId: SID,
      // El vencimiento absoluto es el de la sesión original: el refresh no lo alarga.
      venceEn: new Date(INICIO.getTime() + 30 * 86_400_000),
      usuario: { id: 'u1' },
    });
    expect(cache.marcar).toHaveBeenCalledWith(SID);
  });

  it('FR-015 rechaza el refresh si venció la inactividad o los 30 días', async () => {
    const inactiva = preparar(
      encontrado({ ultimaActividadEn: new Date(AHORA.getTime() - 604_801_000) }),
    );
    expect(await codigo(inactiva.casoDeUso.ejecutar('rt', ctx))).toBe('SESION_INVALIDA');
    expect(inactiva.sesiones.rotarRefresh).not.toHaveBeenCalled();

    const vencida = preparar(encontrado({ venceEn: new Date(AHORA.getTime() - 1) }));
    expect(await codigo(vencida.casoDeUso.ejecutar('rt', ctx))).toBe('SESION_INVALIDA');

    const revocada = preparar(encontrado({ revocadaEn: INICIO, motivoRevocacion: 'LOGOUT' }));
    expect(await codigo(revocada.casoDeUso.ejecutar('rt', ctx))).toBe('SESION_INVALIDA');

    const desconocido = preparar(null);
    expect(await codigo(desconocido.casoDeUso.ejecutar('rt', ctx))).toBe('SESION_INVALIDA');
    expect(await codigo(desconocido.casoDeUso.ejecutar(undefined, ctx))).toBe('SESION_INVALIDA');

    const suspendido = encontrado();
    suspendido.usuario.estado = 'SUSPENDIDA' as never;
    expect(await codigo(preparar(suspendido).casoDeUso.ejecutar('rt', ctx))).toBe(
      'SESION_INVALIDA',
    );
  });

  it('R2 reutilizar un refresh rotado hace más de 20 s revoca la sesión (REUSO_REFRESH), responde SESION_INVALIDA y audita REFRESH_REUSO_DETECTADO', async () => {
    const { casoDeUso, sesiones, auditoria, cache } = preparar(
      encontrado({}, new Date(AHORA.getTime() - 21_000)),
    );

    expect(await codigo(casoDeUso.ejecutar('rt-viejo', ctx))).toBe('SESION_INVALIDA');

    expect(sesiones.revocar).toHaveBeenCalledWith(SID, 'REUSO_REFRESH', AHORA, TX);
    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'REFRESH_REUSO_DETECTADO',
        actorId: 'u1',
        actorRol: 'CLIENTE',
        entidadTipo: 'SESION',
        entidadId: SID,
        resultado: 'RECHAZADO',
        detalles: { sesionId: SID },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
    expect(cache.borrar).toHaveBeenCalledWith([SID]);
    expect(sesiones.rotarRefresh).not.toHaveBeenCalled();
  });

  it('R2 dentro del margen de 20 s responde REFRESH_ROTADO sin revocar', async () => {
    const { casoDeUso, sesiones, auditoria } = preparar(
      encontrado({}, new Date(AHORA.getTime() - 20_000)),
    );

    expect(await codigo(casoDeUso.ejecutar('rt-recien-rotado', ctx))).toBe('REFRESH_ROTADO');
    expect(sesiones.revocar).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('R2 si otro refresh rota el token a la vez responde REFRESH_ROTADO sin revocar', async () => {
    const { casoDeUso, sesiones } = preparar();
    sesiones.rotarRefresh.mockResolvedValueOnce(false);

    expect(await codigo(casoDeUso.ejecutar('rt', ctx))).toBe('REFRESH_ROTADO');
    expect(sesiones.revocar).not.toHaveBeenCalled();
    expect(sesiones.registrarActividad).not.toHaveBeenCalled();
  });
});
