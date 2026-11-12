import type { Usuario } from '../domain/usuario.js';
import { CambiarContrasenaUseCase } from './cambiar-contrasena.use-case.js';

const AHORA = new Date('2026-11-08T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const ACTOR = { id: 'u1', rol: 'CLIENTE', sesionId: 's-actual' } as const;
const DATOS = { currentPassword: 'la-de-siempre', newPassword: 'clave-nueva-123' };
const USUARIO: Usuario = {
  id: 'u1',
  email: 'rosa@mail.com',
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol: 'CLIENTE',
  estado: 'ACTIVA',
  passwordHash: '$argon2id$viejo',
  creadoVia: 'AUTORREGISTRO',
  creadoPor: null,
  creadoEn: AHORA,
  activadoEn: AHORA,
  contrasenaCambiadaEn: null,
};

function preparar(
  opciones: { usuario?: Usuario | null; correcta?: boolean; bloqueado?: boolean } = {},
) {
  const { usuario = USUARIO, correcta = true, bloqueado = false } = opciones;
  const usuarios = {
    buscarPorId: vi.fn().mockResolvedValue(usuario),
    restablecerContrasena: vi.fn().mockResolvedValue(usuario),
  };
  const hasher = {
    hashear: vi.fn().mockResolvedValue('$argon2id$nuevo'),
    verificar: vi.fn().mockResolvedValue(correcta),
    verificarFicticio: vi.fn().mockResolvedValue(false as const),
  };
  const revocar = {
    revocarTodas: vi.fn().mockResolvedValue(['s-otra']),
    limpiarMarcas: vi.fn().mockResolvedValue(undefined),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const contador = {
    estado: vi.fn().mockResolvedValue({ bloqueado, reintentarEnSegundos: bloqueado ? 600 : 0 }),
    registrarFallo: vi.fn().mockResolvedValue({ bloqueado: false, reintentarEnSegundos: 0 }),
    reiniciar: vi.fn(),
  };
  const transacciones = {
    ejecutar: vi.fn(async (trabajo: (tx: never) => Promise<unknown>) => trabajo(TX)),
  };
  const casoDeUso = new CambiarContrasenaUseCase(
    transacciones as never,
    usuarios as never,
    hasher,
    revocar as never,
    auditoria,
    contador,
    { ahora: () => AHORA },
  );
  return { casoDeUso, usuarios, hasher, revocar, auditoria, contador };
}

describe('CambiarContrasenaUseCase', () => {
  it('FR-029 exige la contraseña actual: con una incorrecta responde CONTRASENA_ACTUAL_INCORRECTA y no cambia nada', async () => {
    const { casoDeUso, usuarios, hasher, revocar } = preparar({ correcta: false });

    await expect(casoDeUso.ejecutar(ACTOR, DATOS, ctx)).rejects.toMatchObject({
      codigo: 'CONTRASENA_ACTUAL_INCORRECTA',
    });

    expect(hasher.verificar).toHaveBeenCalledWith('$argon2id$viejo', 'la-de-siempre');
    expect(hasher.hashear).not.toHaveBeenCalled();
    expect(usuarios.restablecerContrasena).not.toHaveBeenCalled();
    expect(revocar.revocarTodas).not.toHaveBeenCalled();
  });

  it('FR-029 una contraseña actual incorrecta audita CONTRASENA_CAMBIADA rechazado con causa y suma al bloqueo de FR-010', async () => {
    const { casoDeUso, auditoria, contador } = preparar({ correcta: false });

    await casoDeUso.ejecutar(ACTOR, DATOS, ctx).catch(() => undefined);

    // Entidad EMAIL: así la cuenta el respaldo con la auditoría cuando Redis falla (research R5).
    expect(auditoria.registrar).toHaveBeenCalledWith({
      accion: 'CONTRASENA_CAMBIADA',
      actorId: 'u1',
      actorRol: 'CLIENTE',
      entidadTipo: 'EMAIL',
      entidadId: 'rosa@mail.com',
      resultado: 'RECHAZADO',
      detalles: { causa: 'CONTRASENA_ACTUAL' },
      ip: '181.65.10.20',
      requestId: 'req-1',
    });
    expect(contador.registrarFallo).toHaveBeenCalledWith('rosa@mail.com', 'u1');
  });

  it('FR-010 con la cuenta bloqueada responde CUENTA_BLOQUEADA_TEMPORALMENTE sin ni verificar la contraseña', async () => {
    const { casoDeUso, hasher } = preparar({ bloqueado: true });

    await expect(casoDeUso.ejecutar(ACTOR, DATOS, ctx)).rejects.toMatchObject({
      codigo: 'CUENTA_BLOQUEADA_TEMPORALMENTE',
      headers: { 'Retry-After': '600' },
    });
    expect(hasher.verificar).not.toHaveBeenCalled();
  });

  it('FR-029 mantiene la sesión actual y revoca las demás (CAMBIO_CONTRASENA)', async () => {
    const { casoDeUso, usuarios, revocar } = preparar();

    await casoDeUso.ejecutar(ACTOR, DATOS, ctx);

    expect(usuarios.restablecerContrasena).toHaveBeenCalledWith('u1', '$argon2id$nuevo', AHORA, TX);
    // `s-actual` es la excepción: sigue abierta.
    expect(revocar.revocarTodas).toHaveBeenCalledWith('u1', 'CAMBIO_CONTRASENA', TX, 's-actual');
    // Las marcas de Redis se borran después del commit.
    expect(revocar.limpiarMarcas).toHaveBeenCalledWith(['s-otra']);
  });

  it('RB-12 audita CONTRASENA_CAMBIADA en la misma transacción, sin contraseñas ni hashes', async () => {
    const { casoDeUso, auditoria } = preparar();

    await casoDeUso.ejecutar(ACTOR, DATOS, ctx);

    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'CONTRASENA_CAMBIADA',
        actorId: 'u1',
        actorRol: 'CLIENTE',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        detalles: { sesionesCerradas: 1 },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
    const texto = JSON.stringify(auditoria.registrar.mock.calls);
    for (const secreto of ['la-de-siempre', 'clave-nueva-123', 'argon2id']) {
      expect(texto).not.toContain(secreto);
    }
  });

  it('FR-030 una cuenta que ya no está activa o no existe responde SESION_INVALIDA', async () => {
    for (const usuario of [null, { ...USUARIO, estado: 'SUSPENDIDA' as const }]) {
      const { casoDeUso, hasher } = preparar({ usuario });

      await expect(casoDeUso.ejecutar(ACTOR, DATOS, ctx)).rejects.toMatchObject({
        codigo: 'SESION_INVALIDA',
      });
      expect(hasher.verificar).not.toHaveBeenCalled();
    }
  });
});
