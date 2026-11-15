import type { EstadoCuenta, Rol } from '@mercado/shared';
import { AppException } from '../../../common/http/app-exception.js';
import type { Usuario } from '../domain/usuario.js';
import { IniciarSesionUseCase } from './iniciar-sesion.use-case.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const credenciales = { email: 'ana@mail.com', password: 'clave-segura' };

function usuario(cambios: Partial<Usuario> = {}): Usuario {
  return {
    id: 'u1',
    email: 'ana@mail.com',
    nombre: 'Ana',
    telefono: '987654321',
    rol: 'CLIENTE' as Rol,
    estado: 'ACTIVA' as EstadoCuenta,
    passwordHash: '$argon2id$real',
    creadoVia: 'AUTORREGISTRO',
    creadoPor: null,
    creadoEn: AHORA,
    activadoEn: AHORA,
    contrasenaCambiadaEn: null,
    ...cambios,
  };
}

function preparar(encontrado: Usuario | null = usuario()) {
  const usuarios = {
    buscarPorId: vi.fn(),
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
    listar: vi.fn(),
    buscarPorEmail: vi.fn().mockResolvedValue(encontrado),
    insertar: vi.fn(),
  };
  const hasher = {
    hashear: vi.fn(),
    verificar: vi.fn().mockResolvedValue(true),
    verificarFicticio: vi.fn().mockResolvedValue(false),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const sinBloqueo = { bloqueado: false, reintentarEnSegundos: 0 };
  const contador = {
    estado: vi.fn().mockResolvedValue(sinBloqueo),
    registrarFallo: vi.fn().mockResolvedValue(sinBloqueo),
    reiniciar: vi.fn().mockResolvedValue(undefined),
  };
  const abrirSesion = {
    abrir: vi.fn(async (u: Usuario) => ({
      accessToken: 'jwt',
      expiraEnSegundos: 900,
      refreshToken: 'rt',
      sesionId: 's1',
      venceEn: AHORA,
      usuario: u,
    })),
    marcar: vi.fn().mockResolvedValue(undefined),
  };
  const transacciones = { ejecutar: vi.fn(async (trabajo: (tx: never) => unknown) => trabajo(TX)) };
  const casoDeUso = new IniciarSesionUseCase(
    transacciones as never,
    usuarios,
    hasher,
    auditoria,
    contador,
    abrirSesion as never,
  );
  return { casoDeUso, usuarios, hasher, auditoria, contador, abrirSesion };
}

async function errorDe(promesa: Promise<unknown>): Promise<AppException> {
  const error = await promesa.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppException);
  return error as AppException;
}

const fallido = (causa: string, extra: Record<string, unknown> = {}) => ({
  accion: 'LOGIN_FALLIDO',
  entidadTipo: 'EMAIL',
  entidadId: 'ana@mail.com',
  resultado: 'RECHAZADO',
  detalles: { causa },
  ip: '181.65.10.20',
  requestId: 'req-1',
  ...extra,
});

describe('IniciarSesionUseCase', () => {
  it('FR-009 email inexistente y contraseña incorrecta producen el mismo error CREDENCIALES_INVALIDAS y verifican contra el hash ficticio', async () => {
    const inexistente = preparar(null);
    const errorA = await errorDe(inexistente.casoDeUso.ejecutar(credenciales, ctx));
    expect(inexistente.hasher.verificarFicticio).toHaveBeenCalledWith('clave-segura');

    const incorrecta = preparar();
    incorrecta.hasher.verificar.mockResolvedValueOnce(false);
    const errorB = await errorDe(incorrecta.casoDeUso.ejecutar(credenciales, ctx));
    expect(incorrecta.hasher.verificar).toHaveBeenCalledWith('$argon2id$real', 'clave-segura');

    for (const error of [errorA, errorB]) {
      expect(error.codigo).toBe('CREDENCIALES_INVALIDAS');
      expect(error.statusCode).toBe(401);
      expect(error.details).toBeUndefined();
    }
    expect(errorA.message).toBe(errorB.message);
    expect(errorA.message).toBe('Email o contraseña incorrectos.');
  });

  it('FR-010 bloqueado rechaza aunque la contraseña sea correcta', async () => {
    const { casoDeUso, contador, hasher, abrirSesion, auditoria } = preparar();
    contador.estado.mockResolvedValueOnce({ bloqueado: true, reintentarEnSegundos: 600 });

    const error = await errorDe(casoDeUso.ejecutar(credenciales, ctx));

    expect(error.codigo).toBe('CUENTA_BLOQUEADA_TEMPORALMENTE');
    expect(error.statusCode).toBe(429);
    expect(error.headers).toEqual({ 'Retry-After': '600' });
    expect(abrirSesion.abrir).not.toHaveBeenCalled();
    expect(hasher.verificar).not.toHaveBeenCalled();
    expect(contador.registrarFallo).not.toHaveBeenCalled();
    expect(auditoria.registrar).toHaveBeenCalledWith(
      fallido('BLOQUEO', { actorId: 'u1', actorRol: 'CLIENTE' }),
    );
  });

  it('FR-010 el fallo que alcanza el límite sigue respondiendo como credenciales', async () => {
    const { casoDeUso, hasher, contador } = preparar();
    hasher.verificar.mockResolvedValueOnce(false);
    contador.registrarFallo.mockResolvedValueOnce({ bloqueado: true, reintentarEnSegundos: 900 });

    expect((await errorDe(casoDeUso.ejecutar(credenciales, ctx))).codigo).toBe(
      'CREDENCIALES_INVALIDAS',
    );
  });

  it('FR-012 cuenta SUSPENDIDA rechaza solo con contraseña correcta; con incorrecta responde como credenciales', async () => {
    const correcta = preparar(usuario({ estado: 'SUSPENDIDA' }));
    const error = await errorDe(correcta.casoDeUso.ejecutar(credenciales, ctx));
    expect(error.codigo).toBe('CUENTA_SUSPENDIDA');
    expect(error.statusCode).toBe(403);
    expect(correcta.abrirSesion.abrir).not.toHaveBeenCalled();
    expect(correcta.auditoria.registrar).toHaveBeenCalledWith(
      fallido('SUSPENDIDA', { actorId: 'u1', actorRol: 'CLIENTE' }),
    );
    expect(correcta.contador.registrarFallo).not.toHaveBeenCalled();

    const incorrecta = preparar(usuario({ estado: 'SUSPENDIDA' }));
    incorrecta.hasher.verificar.mockResolvedValueOnce(false);
    expect((await errorDe(incorrecta.casoDeUso.ejecutar(credenciales, ctx))).codigo).toBe(
      'CREDENCIALES_INVALIDAS',
    );
  });

  it('FR-021a cuenta PENDIENTE responde como credenciales y suma al bloqueo', async () => {
    const { casoDeUso, hasher, auditoria, contador } = preparar(
      usuario({ estado: 'PENDIENTE_ACTIVACION', passwordHash: null, rol: 'COMERCIANTE' }),
    );

    const error = await errorDe(casoDeUso.ejecutar(credenciales, ctx));

    expect(error.codigo).toBe('CREDENCIALES_INVALIDAS');
    expect(hasher.verificarFicticio).toHaveBeenCalled();
    expect(auditoria.registrar).toHaveBeenCalledWith(
      fallido('PENDIENTE', { actorId: 'u1', actorRol: 'COMERCIANTE' }),
    );
    // R5: suma igual que cualquier otro email, para no revelar que la cuenta existe.
    expect(contador.registrarFallo).toHaveBeenCalledWith('ana@mail.com', 'u1');
  });

  it('RB-12 audita LOGIN_OK y LOGIN_FALLIDO con causa, email intentado y sin actor si no existe', async () => {
    const ok = preparar();
    await ok.casoDeUso.ejecutar(credenciales, ctx);
    expect(ok.auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'LOGIN_OK',
        actorId: 'u1',
        actorRol: 'CLIENTE',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        detalles: { sesionId: 's1' },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );

    const inexistente = preparar(null);
    await errorDe(inexistente.casoDeUso.ejecutar(credenciales, ctx));
    expect(inexistente.auditoria.registrar).toHaveBeenCalledWith(
      fallido('CREDENCIALES', { actorId: null, actorRol: null }),
    );
  });

  it('R5 solo los fallos con causa CREDENCIALES o PENDIENTE suman al contador', async () => {
    const inexistente = preparar(null);
    await errorDe(inexistente.casoDeUso.ejecutar(credenciales, ctx));
    expect(inexistente.contador.registrarFallo).toHaveBeenCalledWith('ana@mail.com', null);

    const incorrecta = preparar();
    incorrecta.hasher.verificar.mockResolvedValueOnce(false);
    await errorDe(incorrecta.casoDeUso.ejecutar(credenciales, ctx));
    expect(incorrecta.contador.registrarFallo).toHaveBeenCalledWith('ana@mail.com', 'u1');

    const pendiente = preparar(usuario({ estado: 'PENDIENTE_ACTIVACION', passwordHash: null }));
    await errorDe(pendiente.casoDeUso.ejecutar(credenciales, ctx));
    expect(pendiente.contador.registrarFallo).toHaveBeenCalledWith('ana@mail.com', 'u1');

    const bloqueado = preparar();
    bloqueado.contador.estado.mockResolvedValueOnce({ bloqueado: true, reintentarEnSegundos: 60 });
    await errorDe(bloqueado.casoDeUso.ejecutar(credenciales, ctx));
    expect(bloqueado.contador.registrarFallo).not.toHaveBeenCalled();
  });

  it('FR-010 un login correcto reinicia el contador del email', async () => {
    const { casoDeUso, contador, abrirSesion } = preparar();

    const resultado = await casoDeUso.ejecutar(credenciales, ctx);

    expect(resultado).toMatchObject({ accessToken: 'jwt', usuario: { id: 'u1' } });
    expect(contador.reiniciar).toHaveBeenCalledWith('ana@mail.com');
    expect(abrirSesion.marcar).toHaveBeenCalledWith('s1');
  });

  it('FR-015 fija la inactividad de la sesión según el rol', async () => {
    // AbrirSesion recibe el usuario con su rol y calcula la inactividad (ver abrir-sesion.spec).
    const { casoDeUso, abrirSesion } = preparar(usuario({ rol: 'ADMIN', creadoVia: 'SEED' }));

    await casoDeUso.ejecutar(credenciales, ctx);

    expect(abrirSesion.abrir).toHaveBeenCalledWith(
      expect.objectContaining({ rol: 'ADMIN' }),
      ctx,
      TX,
    );
  });
});
