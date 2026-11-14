import { createHash } from 'node:crypto';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type { Usuario } from '../domain/usuario.js';
import { CrearUsuarioUseCase } from './crear-usuario.use-case.js';
import { EnlacesActivacion } from './enlaces-activacion.service.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const actor = { id: 'admin-1', rol: 'ADMIN' as const };
const datos = {
  name: 'Rosa Quispe',
  email: 'rosa@mail.com',
  phone: '987654321',
  role: 'COMERCIANTE' as const,
};
const config = { APP_WEB_URL: 'https://mercado.pe', AUTH_ACTIVATION_TTL_SECONDS: 72 * 3600 };

function preparar() {
  const eventos: string[] = [];
  const usuarios = {
    buscarPorId: vi.fn(),
    buscarResumenes: vi.fn(),
    buscarPorIdParaActualizar: vi.fn(),
    listar: vi.fn(),
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(async (nuevo): Promise<Usuario> => ({
      ...nuevo,
      id: 'u1',
      creadoEn: AHORA,
      activadoEn: nuevo.activadoEn ?? null,
      contrasenaCambiadaEn: null,
    })),
    insertarSiNoExiste: vi.fn(),
    cambiarEstado: vi.fn(),
    bloquearGestionDeEstados: vi.fn(),
    contarAdminsActivos: vi.fn(),
    activar: vi.fn(),
    corregir: vi.fn(),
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
  const reloj = { ahora: () => AHORA };
  const enlaces = new EnlacesActivacion(config, tokens, encolar as never, auditoria, reloj);
  const casoDeUso = new CrearUsuarioUseCase(transacciones as never, usuarios, enlaces, auditoria);
  return { casoDeUso, usuarios, tokens, auditoria, encolar, eventos };
}

/** Token en claro del enlace del último correo encolado. */
function tokenDelCorreo(encolar: ReturnType<typeof preparar>['encolar']): string {
  const correo = (encolar.encolar.mock.calls.at(-1) as unknown[])[0] as { texto: string };
  return /\/activar#t=([A-Za-z0-9_-]{43})/.exec(correo.texto)![1]!;
}

describe('CrearUsuarioUseCase', () => {
  it('FR-021 crea la cuenta PENDIENTE sin contraseña, emite un enlace de 72 h y lo encola después del commit', async () => {
    const { casoDeUso, usuarios, tokens, encolar, eventos } = preparar();

    const creado = await casoDeUso.ejecutar(datos, actor, ctx);

    expect(usuarios.insertar).toHaveBeenCalledWith(
      {
        email: 'rosa@mail.com',
        nombre: 'Rosa Quispe',
        telefono: '987654321',
        rol: 'COMERCIANTE',
        estado: 'PENDIENTE_ACTIVACION',
        passwordHash: null,
        creadoVia: 'ADMIN',
        creadoPor: 'admin-1',
        activadoEn: null,
      },
      TX,
    );
    expect(tokens.emitir).toHaveBeenCalledWith(
      {
        usuarioId: 'u1',
        proposito: 'ACTIVACION',
        tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        enviadoA: 'rosa@mail.com',
        expiraEn: new Date(AHORA.getTime() + 72 * 3600 * 1000),
      },
      AHORA,
      TX,
    );
    expect(encolar.encolar).toHaveBeenCalledWith(
      expect.objectContaining({
        para: 'rosa@mail.com',
        texto: expect.stringContaining('https://mercado.pe/activar#t='),
      }),
    );
    expect(eventos).toEqual(['commit', 'encolar']);
    expect(creado).not.toHaveProperty('passwordHash');
    expect(creado).toMatchObject({ id: 'u1', estado: 'PENDIENTE_ACTIVACION' });
  });

  it('FR-022 rechaza el rol CLIENTE', async () => {
    const { casoDeUso, usuarios, encolar } = preparar();

    await expect(
      casoDeUso.ejecutar({ ...datos, role: 'CLIENTE' as never }, actor, ctx),
    ).rejects.toMatchObject({ codigo: 'OPERACION_NO_PERMITIDA' });
    expect(usuarios.insertar).not.toHaveBeenCalled();
    expect(encolar.encolar).not.toHaveBeenCalled();
  });

  it('FR-003 rechaza un email en uso', async () => {
    const { casoDeUso, usuarios, tokens, auditoria, encolar } = preparar();
    usuarios.insertar.mockRejectedValueOnce(
      new ErrorDominio('EMAIL_EN_USO', 'Este email ya está registrado.'),
    );

    await expect(casoDeUso.ejecutar(datos, actor, ctx)).rejects.toMatchObject({
      codigo: 'EMAIL_EN_USO',
    });
    expect(tokens.emitir).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
    expect(encolar.encolar).not.toHaveBeenCalled();
  });

  it('Principio X si el correo no se encola el alta se completa y se audita con correo NO_ENCOLADO', async () => {
    const { casoDeUso, auditoria, encolar } = preparar();
    encolar.encolar.mockResolvedValueOnce('NO_ENCOLADO' as never);

    await expect(casoDeUso.ejecutar(datos, actor, ctx)).resolves.toMatchObject({ id: 'u1' });

    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'ACTIVACION_ENVIADA',
        detalles: { correo: 'NO_ENCOLADO', enviadoA: 'rosa@mail.com' },
      }),
    );
  });

  it('FR-020 el token se guarda solo como SHA-256', async () => {
    const { casoDeUso, tokens, encolar, auditoria } = preparar();

    await casoDeUso.ejecutar(datos, actor, ctx);

    const token = tokenDelCorreo(encolar);
    const guardado = tokens.emitir.mock.calls[0]![0] as { tokenHash: string };
    expect(guardado.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(tokens.emitir.mock.calls)).not.toContain(token);
    expect(JSON.stringify(auditoria.registrar.mock.calls)).not.toContain(token);
  });

  it('RB-12 audita USUARIO_CREADO en la transacción y ACTIVACION_ENVIADA con el resultado del encolado', async () => {
    const { casoDeUso, auditoria } = preparar();

    await casoDeUso.ejecutar(datos, actor, ctx);

    const comun = {
      actorId: 'admin-1',
      actorRol: 'ADMIN',
      entidadTipo: 'USUARIO',
      entidadId: 'u1',
      resultado: 'OK',
      ip: '181.65.10.20',
      requestId: 'req-1',
    };
    expect(auditoria.registrar).toHaveBeenNthCalledWith(
      1,
      { ...comun, accion: 'USUARIO_CREADO', detalles: { rol: 'COMERCIANTE', via: 'admin' } },
      TX,
    );
    expect(auditoria.registrar).toHaveBeenNthCalledWith(2, {
      ...comun,
      accion: 'ACTIVACION_ENVIADA',
      detalles: { correo: 'ENCOLADO', enviadoA: 'rosa@mail.com' },
    });
  });
});
