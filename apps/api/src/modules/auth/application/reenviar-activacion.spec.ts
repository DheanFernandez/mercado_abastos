import type { EstadoCuenta } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';
import { EnlacesActivacion } from './enlaces-activacion.service.js';
import { ReenviarActivacionUseCase } from './reenviar-activacion.use-case.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const actor = { id: 'admin-1', rol: 'ADMIN' as const };
const config = { APP_WEB_URL: 'https://mercado.pe', AUTH_ACTIVATION_TTL_SECONDS: 72 * 3600 };

const usuarioEn = (estado: EstadoCuenta): Usuario => ({
  id: 'u1',
  email: 'rosa@mail.com',
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol: 'REPARTIDOR',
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
  const enlaces = new EnlacesActivacion(config, tokens, encolar as never, auditoria, {
    ahora: () => AHORA,
  });
  const casoDeUso = new ReenviarActivacionUseCase(transacciones as never, usuarios, enlaces);
  return { casoDeUso, usuarios, tokens, auditoria, encolar, eventos };
}

describe('ReenviarActivacionUseCase', () => {
  it('FR-021a reenviar invalida el enlace anterior, solo vale en PENDIENTE y audita ACTIVACION_REENVIADA', async () => {
    const { casoDeUso, usuarios, tokens, auditoria, encolar, eventos } = preparar();

    await casoDeUso.ejecutar('u1', actor, ctx);

    expect(usuarios.buscarPorIdParaActualizar).toHaveBeenCalledWith('u1', TX);
    // `emitir` invalida el enlace vigente y guarda el nuevo en la misma transacción.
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
    expect(auditoria.registrar).toHaveBeenCalledWith({
      accion: 'ACTIVACION_REENVIADA',
      actorId: 'admin-1',
      actorRol: 'ADMIN',
      entidadTipo: 'USUARIO',
      entidadId: 'u1',
      resultado: 'OK',
      detalles: { correo: 'ENCOLADO', enviadoA: 'rosa@mail.com' },
      ip: '181.65.10.20',
      requestId: 'req-1',
    });

    for (const estado of ['ACTIVA', 'SUSPENDIDA'] as const) {
      const otro = preparar(estado);
      await expect(otro.casoDeUso.ejecutar('u1', actor, ctx), estado).rejects.toMatchObject({
        codigo: 'TRANSICION_INVALIDA',
      });
      expect(otro.tokens.emitir).not.toHaveBeenCalled();
      expect(otro.encolar.encolar).not.toHaveBeenCalled();
    }
  });

  it('FR-021a un usuario inexistente responde NO_ENCONTRADO', async () => {
    const { casoDeUso, usuarios } = preparar();
    usuarios.buscarPorIdParaActualizar.mockResolvedValueOnce(null);

    await expect(casoDeUso.ejecutar('nadie', actor, ctx)).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
    });
  });
});
