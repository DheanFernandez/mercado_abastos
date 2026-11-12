import type { EstadoCuenta } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';
import { CorregirUsuarioUseCase } from './corregir-usuario.use-case.js';
import { EnlacesActivacion } from './enlaces-activacion.service.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const actor = { id: 'admin-1', rol: 'ADMIN' as const };
const config = { APP_WEB_URL: 'https://mercado.pe', AUTH_ACTIVATION_TTL_SECONDS: 72 * 3600 };

const usuarioEn = (estado: EstadoCuenta): Usuario => ({
  id: 'u1',
  email: 'rosa@mal.com',
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol: 'COMERCIANTE',
  estado,
  passwordHash: estado === 'PENDIENTE_ACTIVACION' ? null : '$argon2id$hash',
  creadoVia: 'ADMIN',
  creadoPor: 'admin-1',
  creadoEn: AHORA,
  activadoEn: null,
  contrasenaCambiadaEn: null,
});

function preparar(estado: EstadoCuenta = 'PENDIENTE_ACTIVACION') {
  const eventos: string[] = [];
  const usuarios = {
    buscarPorId: vi.fn(),
    buscarResumenes: vi.fn(),
    buscarPorIdParaActualizar: vi.fn().mockResolvedValue(usuarioEn(estado)),
    listar: vi.fn(),
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(),
    insertarSiNoExiste: vi.fn(),
    cambiarEstado: vi.fn(),
    bloquearGestionDeEstados: vi.fn(),
    contarAdminsActivos: vi.fn(),
    activar: vi.fn(),
    corregir: vi.fn(
      async (_id: string, campos: Partial<Pick<Usuario, 'nombre' | 'telefono' | 'email'>>) => ({
        ...usuarioEn(estado),
        ...campos,
      }),
    ),
    restablecerContrasena: vi.fn(),
    cambiarRol: vi.fn(),
  };
  const tokens = {
    emitir: vi.fn().mockResolvedValue(undefined),
    consumir: vi.fn(),
    invalidarPendientes: vi.fn(),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const encolar = {
    encolar: vi.fn(async () => {
      eventos.push('encolar');
      return 'ENCOLADO' as const;
    }),
  };
  const transacciones = {
    ejecutar: vi.fn(async (trabajo: (tx: never) => Promise<unknown>) => {
      const resultado = await trabajo(TX);
      eventos.push('commit');
      return resultado;
    }),
  };
  const enlaces = new EnlacesActivacion(config, tokens, encolar as never, auditoria, {
    ahora: () => AHORA,
  });
  const casoDeUso = new CorregirUsuarioUseCase(
    transacciones as never,
    usuarios,
    enlaces,
    auditoria,
  );
  return { casoDeUso, usuarios, tokens, auditoria, encolar, eventos };
}

describe('CorregirUsuarioUseCase', () => {
  it('FR-025a corregir el email invalida el enlace y envía uno nuevo al email corregido; el anterior queda libre', async () => {
    const { casoDeUso, usuarios, tokens, encolar, auditoria, eventos } = preparar();

    const corregido = await casoDeUso.ejecutar('u1', { email: 'rosa@mail.com' }, actor, ctx);

    // El UPDATE del email libera el anterior (UNIQUE) en la misma transacción.
    expect(usuarios.corregir).toHaveBeenCalledWith('u1', { email: 'rosa@mail.com' }, TX);
    expect(tokens.emitir).toHaveBeenCalledWith(
      expect.objectContaining({
        usuarioId: 'u1',
        proposito: 'ACTIVACION',
        enviadoA: 'rosa@mail.com',
      }),
      AHORA,
      TX,
    );
    expect(encolar.encolar).toHaveBeenCalledWith(
      expect.objectContaining({ para: 'rosa@mail.com' }),
    );
    expect(eventos).toEqual(['commit', 'encolar']);
    // RB-12: el cambio de email queda en USUARIO_CORREGIDO (en la transacción), sin el token.
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'USUARIO_CORREGIDO',
        detalles: { cambios: { email: { antes: 'rosa@mal.com', despues: 'rosa@mail.com' } } },
      }),
      TX,
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'ACTIVACION_REENVIADA',
        detalles: { correo: 'ENCOLADO', enviadoA: 'rosa@mail.com' },
      }),
    );
    expect(corregido).toMatchObject({ email: 'rosa@mail.com' });
    expect(corregido).not.toHaveProperty('passwordHash');
  });

  it('FR-025a audita USUARIO_CORREGIDO con antes y después', async () => {
    const { casoDeUso, auditoria } = preparar('ACTIVA');

    await casoDeUso.ejecutar('u1', { name: 'Rosa Q.', phone: '912345678' }, actor, ctx);

    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'USUARIO_CORREGIDO',
        actorId: 'admin-1',
        actorRol: 'ADMIN',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        detalles: {
          cambios: {
            name: { antes: 'Rosa Quispe', despues: 'Rosa Q.' },
            phone: { antes: '987654321', despues: '912345678' },
          },
        },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
  });

  it('FR-025a en una cuenta activa el email no se corrige (EMAIL_NO_EDITABLE) y no cambia nada', async () => {
    const { casoDeUso, usuarios, tokens, auditoria } = preparar('ACTIVA');

    await expect(
      casoDeUso.ejecutar('u1', { name: 'Rosa Q.', email: 'otra@mail.com' }, actor, ctx),
    ).rejects.toMatchObject({ codigo: 'EMAIL_NO_EDITABLE' });
    expect(usuarios.corregir).not.toHaveBeenCalled();
    expect(tokens.emitir).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('FR-025a sin cambios reales no escribe ni audita', async () => {
    const { casoDeUso, usuarios, auditoria } = preparar('ACTIVA');

    await casoDeUso.ejecutar('u1', { name: 'Rosa Quispe' }, actor, ctx);

    expect(usuarios.corregir).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('FR-025a un usuario inexistente responde NO_ENCONTRADO', async () => {
    const { casoDeUso, usuarios } = preparar();
    usuarios.buscarPorIdParaActualizar.mockResolvedValueOnce(null);

    await expect(casoDeUso.ejecutar('nadie', { name: 'Rosa' }, actor, ctx)).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
    });
  });
});
