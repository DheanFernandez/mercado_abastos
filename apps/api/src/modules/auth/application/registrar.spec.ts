import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type { Usuario } from '../domain/usuario.js';
import type { SesionAbierta } from './abrir-sesion.js';
import { RegistrarUseCase } from './registrar.use-case.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const datos = {
  name: 'Ana Quispe',
  email: 'ana@mail.com',
  phone: '987654321',
  password: 'clave-segura',
};

function preparar() {
  const insertados: Usuario[] = [];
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
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(async (nuevo): Promise<Usuario> => {
      const usuario: Usuario = {
        ...nuevo,
        id: 'u1',
        creadoEn: AHORA,
        activadoEn: nuevo.activadoEn ?? null,
        contrasenaCambiadaEn: null,
      };
      insertados.push(usuario);
      return usuario;
    }),
  };
  const hasher = {
    hashear: vi.fn().mockResolvedValue('$argon2id$hash'),
    verificar: vi.fn(),
    verificarFicticio: vi.fn(),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const sesion: Omit<SesionAbierta, 'usuario'> = {
    accessToken: 'jwt',
    expiraEnSegundos: 900,
    refreshToken: 'rt',
    sesionId: 's1',
    venceEn: new Date(AHORA.getTime() + 30 * 86_400_000),
  };
  const abrirSesion = {
    abrir: vi.fn(async (usuario: Usuario) => ({ ...sesion, usuario })),
    marcar: vi.fn().mockResolvedValue(undefined),
  };
  const transacciones = { ejecutar: vi.fn(async (trabajo: (tx: never) => unknown) => trabajo(TX)) };
  const casoDeUso = new RegistrarUseCase(
    transacciones as never,
    usuarios,
    hasher,
    auditoria,
    abrirSesion as never,
    { ahora: () => AHORA },
  );
  return { casoDeUso, usuarios, hasher, auditoria, abrirSesion, transacciones, insertados };
}

describe('RegistrarUseCase', () => {
  it('FR-004 crea un CLIENTE ACTIVA con created_via AUTORREGISTRO', async () => {
    const { casoDeUso, usuarios, hasher } = preparar();

    await casoDeUso.ejecutar(datos, ctx);

    expect(hasher.hashear).toHaveBeenCalledWith('clave-segura');
    expect(usuarios.insertar).toHaveBeenCalledWith(
      {
        email: 'ana@mail.com',
        nombre: 'Ana Quispe',
        telefono: '987654321',
        rol: 'CLIENTE',
        estado: 'ACTIVA',
        passwordHash: '$argon2id$hash',
        creadoVia: 'AUTORREGISTRO',
        creadoPor: null,
        activadoEn: AHORA,
      },
      TX,
    );
  });

  it('FR-006 ignora el rol enviado', async () => {
    const { casoDeUso, usuarios } = preparar();

    await casoDeUso.ejecutar({ ...datos, role: 'ADMIN' } as typeof datos, ctx);

    expect(usuarios.insertar.mock.calls[0]![0]).toMatchObject({ rol: 'CLIENTE' });
  });

  it('FR-007 devuelve una sesión nueva', async () => {
    const { casoDeUso, abrirSesion } = preparar();

    const resultado = await casoDeUso.ejecutar(datos, ctx);

    expect(abrirSesion.abrir).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }), ctx, TX);
    expect(resultado).toMatchObject({
      accessToken: 'jwt',
      refreshToken: 'rt',
      usuario: { id: 'u1' },
    });
    // La marca de Redis se escribe después del commit.
    expect(abrirSesion.marcar).toHaveBeenCalledWith('s1');
  });

  it('FR-003 rechaza un email en uso con EMAIL_EN_USO', async () => {
    const { casoDeUso, usuarios, auditoria, abrirSesion } = preparar();
    usuarios.insertar.mockRejectedValueOnce(
      new ErrorDominio('EMAIL_EN_USO', 'Este email ya está registrado.'),
    );

    await expect(casoDeUso.ejecutar(datos, ctx)).rejects.toMatchObject({ codigo: 'EMAIL_EN_USO' });
    expect(auditoria.registrar).not.toHaveBeenCalled();
    expect(abrirSesion.abrir).not.toHaveBeenCalled();
    expect(abrirSesion.marcar).not.toHaveBeenCalled();
  });

  it('RB-12 audita REGISTRO dentro de la misma transacción', async () => {
    const { casoDeUso, auditoria } = preparar();

    await casoDeUso.ejecutar(datos, ctx);

    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'REGISTRO',
        actorId: 'u1',
        actorRol: 'CLIENTE',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
  });

  it('FR-039 hashea la contraseña antes de abrir la transacción', async () => {
    const { casoDeUso, hasher, transacciones } = preparar();

    await casoDeUso.ejecutar(datos, ctx);

    expect(hasher.hashear.mock.invocationCallOrder[0]).toBeLessThan(
      transacciones.ejecutar.mock.invocationCallOrder[0]!,
    );
  });
});
