import { createHash } from 'node:crypto';
import type { Usuario } from '../domain/usuario.js';
import type { SesionAbierta } from './abrir-sesion.js';
import { ActivarCuentaUseCase } from './activar-cuenta.use-case.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const TOKEN = 'a'.repeat(43);
const datos = { token: TOKEN, password: 'clave-nueva-123' };

const pendiente: Usuario = {
  id: 'u1',
  email: 'rosa@mail.com',
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol: 'COMERCIANTE',
  estado: 'PENDIENTE_ACTIVACION',
  passwordHash: null,
  creadoVia: 'ADMIN',
  creadoPor: 'admin-1',
  creadoEn: AHORA,
  activadoEn: null,
  contrasenaCambiadaEn: null,
};

function preparar() {
  const eventos: string[] = [];
  const usuarios = {
    buscarPorId: vi.fn(),
    buscarResumenes: vi.fn(),
    buscarPorIdParaActualizar: vi.fn(),
    listar: vi.fn(),
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(),
    insertarSiNoExiste: vi.fn(),
    cambiarEstado: vi.fn(),
    bloquearGestionDeEstados: vi.fn(),
    contarAdminsActivos: vi.fn(),
    activar: vi.fn(
      async (_id: string, passwordHash: string, ahora: Date): Promise<Usuario | null> => ({
        ...pendiente,
        estado: 'ACTIVA',
        passwordHash,
        activadoEn: ahora,
      }),
    ),
    corregir: vi.fn(),
    restablecerContrasena: vi.fn(),
    cambiarRol: vi.fn(),
  };
  const tokens = {
    emitir: vi.fn(),
    consumir: vi.fn().mockResolvedValue('u1'),
    invalidarPendientes: vi.fn(),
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
    sesionId: '5d0f5a52-4a49-4a52-9a52-0f5a524a4952',
    venceEn: new Date(AHORA.getTime() + 30 * 86_400_000),
  };
  const abrirSesion = {
    abrir: vi.fn(async (usuario: Usuario) => ({ ...sesion, usuario })),
    marcar: vi.fn(async () => {
      eventos.push('marcar');
    }),
  };
  const contador = {
    estado: vi.fn(),
    registrarFallo: vi.fn(),
    reiniciar: vi.fn(async () => {
      eventos.push('reiniciar');
    }),
  };
  const transacciones = {
    ejecutar: vi.fn(async (trabajo: (tx: never) => Promise<unknown>) => {
      const resultado = await trabajo(TX);
      eventos.push('commit');
      return resultado;
    }),
  };
  const casoDeUso = new ActivarCuentaUseCase(
    transacciones as never,
    usuarios,
    tokens,
    hasher,
    auditoria,
    abrirSesion as never,
    contador,
    { ahora: () => AHORA },
  );
  return { casoDeUso, usuarios, tokens, hasher, auditoria, abrirSesion, contador, eventos };
}

describe('ActivarCuentaUseCase', () => {
  it('FR-021 activar consume el enlace, define la contraseña, pasa a ACTIVA y abre sesión', async () => {
    const { casoDeUso, usuarios, tokens, hasher, abrirSesion, contador, eventos } = preparar();

    const resultado = await casoDeUso.ejecutar(datos, ctx);

    expect(hasher.hashear).toHaveBeenCalledWith('clave-nueva-123');
    expect(tokens.consumir).toHaveBeenCalledWith(
      createHash('sha256').update(TOKEN).digest('hex'),
      'ACTIVACION',
      AHORA,
      TX,
    );
    expect(usuarios.activar).toHaveBeenCalledWith('u1', '$argon2id$hash', AHORA, TX);
    expect(abrirSesion.abrir).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1', estado: 'ACTIVA' }),
      ctx,
      TX,
    );
    expect(resultado).toMatchObject({ accessToken: 'jwt', usuario: { estado: 'ACTIVA' } });
    // FR-010: la activación reinicia el bloqueo por email; la marca de Redis va tras el commit.
    expect(contador.reiniciar).toHaveBeenCalledWith('rosa@mail.com');
    expect(eventos).toEqual(['commit', 'reiniciar', 'marcar']);
  });

  it('FR-021a un enlace usado, caducado o sustituido responde TOKEN_INVALIDO sin cambios', async () => {
    const { casoDeUso, usuarios, tokens, auditoria, abrirSesion } = preparar();
    tokens.consumir.mockResolvedValueOnce(null);

    await expect(casoDeUso.ejecutar(datos, ctx)).rejects.toMatchObject({
      codigo: 'TOKEN_INVALIDO',
    });
    expect(usuarios.activar).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
    expect(abrirSesion.abrir).not.toHaveBeenCalled();
  });

  it('FR-021 si la cuenta ya no está pendiente responde TOKEN_INVALIDO y revierte el consumo', async () => {
    const { casoDeUso, usuarios, abrirSesion } = preparar();
    usuarios.activar.mockResolvedValueOnce(null);

    await expect(casoDeUso.ejecutar(datos, ctx)).rejects.toMatchObject({
      codigo: 'TOKEN_INVALIDO',
    });
    expect(abrirSesion.abrir).not.toHaveBeenCalled();
  });

  it('RB-12 audita CUENTA_ACTIVADA en la transacción con la sesión abierta', async () => {
    const { casoDeUso, auditoria } = preparar();

    await casoDeUso.ejecutar(datos, ctx);

    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'CUENTA_ACTIVADA',
        actorId: 'u1',
        actorRol: 'COMERCIANTE',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        detalles: { sesionId: '5d0f5a52-4a49-4a52-9a52-0f5a524a4952' },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
  });
});
