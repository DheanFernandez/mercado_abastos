import { createHash } from 'node:crypto';
import type { Usuario } from '../domain/usuario.js';
import { RestablecerContrasenaUseCase } from './restablecer-contrasena.use-case.js';

const AHORA = new Date('2026-11-08T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const TOKEN = 'b'.repeat(43);
const datos = { token: TOKEN, password: 'clave-nueva-123' };

const activa: Usuario = {
  id: 'u1',
  email: 'rosa@mail.com',
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol: 'REPARTIDOR',
  estado: 'ACTIVA',
  passwordHash: '$argon2id$viejo',
  creadoVia: 'ADMIN',
  creadoPor: 'admin-1',
  creadoEn: AHORA,
  activadoEn: AHORA,
  contrasenaCambiadaEn: null,
};

function preparar() {
  const eventos: string[] = [];
  const usuarios = {
    restablecerContrasena: vi.fn(
      async (_id: string, passwordHash: string, ahora: Date): Promise<Usuario | null> => ({
        ...activa,
        passwordHash,
        contrasenaCambiadaEn: ahora,
      }),
    ),
  };
  const tokens = { consumir: vi.fn().mockResolvedValue('u1') };
  const hasher = {
    hashear: vi.fn(async () => {
      eventos.push('hash');
      return '$argon2id$nuevo';
    }),
    verificar: vi.fn(),
    verificarFicticio: vi.fn(),
  };
  const revocar = {
    revocarTodas: vi.fn().mockResolvedValue(['s1', 's2']),
    limpiarMarcas: vi.fn(async () => {
      eventos.push('limpiar');
    }),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const contador = {
    estado: vi.fn(),
    registrarFallo: vi.fn(),
    reiniciar: vi.fn(async () => {
      eventos.push('reiniciar');
    }),
  };
  const transacciones = {
    ejecutar: vi.fn(async (trabajo: (tx: never) => Promise<unknown>) => {
      eventos.push('inicio');
      const resultado = await trabajo(TX);
      eventos.push('commit');
      return resultado;
    }),
  };
  const casoDeUso = new RestablecerContrasenaUseCase(
    transacciones as never,
    usuarios as never,
    tokens as never,
    hasher,
    revocar as never,
    auditoria,
    contador,
    { ahora: () => AHORA },
  );
  return { casoDeUso, usuarios, tokens, hasher, revocar, auditoria, contador, eventos };
}

describe('RestablecerContrasenaUseCase', () => {
  it('FR-019 cambia la contraseña, consume el enlace, revoca todas las sesiones (RESTABLECIMIENTO) y levanta el bloqueo de FR-010', async () => {
    const { casoDeUso, usuarios, tokens, revocar, contador, eventos } = preparar();

    await expect(casoDeUso.ejecutar(datos, ctx)).resolves.toBeUndefined();

    // El enlace se busca por su SHA-256 (FR-020), con el propósito y la hora del Reloj.
    expect(tokens.consumir).toHaveBeenCalledWith(
      createHash('sha256').update(TOKEN).digest('hex'),
      'RECUPERACION',
      AHORA,
      TX,
    );
    expect(usuarios.restablecerContrasena).toHaveBeenCalledWith('u1', '$argon2id$nuevo', AHORA, TX);
    expect(revocar.revocarTodas).toHaveBeenCalledWith('u1', 'RESTABLECIMIENTO', TX);
    expect(revocar.limpiarMarcas).toHaveBeenCalledWith(['s1', 's2']);
    expect(contador.reiniciar).toHaveBeenCalledWith('rosa@mail.com');
    // argon2 fuera de la transacción; Redis después del commit.
    expect(eventos).toEqual(['hash', 'inicio', 'commit', 'limpiar', 'reiniciar']);
  });

  it('FR-018 un enlace usado, caducado, sustituido o de una cuenta que ya no está ACTIVA responde TOKEN_INVALIDO sin cambiar nada', async () => {
    for (const caso of ['enlace', 'cuenta'] as const) {
      const { casoDeUso, usuarios, tokens, revocar, auditoria, contador } = preparar();
      if (caso === 'enlace') tokens.consumir.mockResolvedValueOnce(null);
      else usuarios.restablecerContrasena.mockResolvedValueOnce(null);

      await expect(casoDeUso.ejecutar(datos, ctx), caso).rejects.toMatchObject({
        codigo: 'TOKEN_INVALIDO',
      });
      if (caso === 'enlace') expect(usuarios.restablecerContrasena).not.toHaveBeenCalled();
      expect(revocar.revocarTodas, caso).not.toHaveBeenCalled();
      expect(auditoria.registrar, caso).not.toHaveBeenCalled();
      expect(contador.reiniciar, caso).not.toHaveBeenCalled();
    }
  });

  it('RB-12 audita RECUPERACION_USADA', async () => {
    const { casoDeUso, auditoria } = preparar();

    await casoDeUso.ejecutar(datos, ctx);

    // Entidad USUARIO con resultado OK: es el reinicio que usa el respaldo sin Redis (research R5).
    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'RECUPERACION_USADA',
        actorId: 'u1',
        actorRol: 'REPARTIDOR',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        detalles: { sesionesCerradas: 2 },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
    expect(JSON.stringify(auditoria.registrar.mock.calls)).not.toContain(TOKEN);
    expect(JSON.stringify(auditoria.registrar.mock.calls)).not.toContain('clave-nueva-123');
  });
});
