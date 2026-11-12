import type { EstadoCuenta } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';
import { ReactivarUseCase } from './reactivar.use-case.js';

const AHORA = new Date('2026-10-14T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const actor = { id: 'admin-1', rol: 'ADMIN' as const };
const MOTIVO = 'Se aclaró la incidencia';

const usuarioCon = (estado: EstadoCuenta, passwordHash: string | null): Usuario => ({
  id: 'u1',
  email: 'rosa@mail.com',
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol: 'REPARTIDOR',
  estado,
  passwordHash,
  creadoVia: 'ADMIN',
  creadoPor: null,
  creadoEn: AHORA,
  activadoEn: null,
  contrasenaCambiadaEn: null,
});

function preparar(objetivo: Usuario = usuarioCon('SUSPENDIDA', '$argon2id$hash')) {
  const usuarios = {
    buscarPorId: vi.fn(),
    buscarResumenes: vi.fn(),
    buscarPorIdParaActualizar: vi.fn().mockResolvedValue(objetivo),
    listar: vi.fn(),
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(),
    insertarSiNoExiste: vi.fn(),
    activar: vi.fn(),
    corregir: vi.fn(),
    restablecerContrasena: vi.fn(),
    cambiarRol: vi.fn(),
    cambiarEstado: vi.fn(async (_id: string, estado: EstadoCuenta) => ({ ...objetivo, estado })),
    bloquearGestionDeEstados: vi.fn().mockResolvedValue(undefined),
    contarAdminsActivos: vi.fn(),
  };
  const historial = {
    listarPorUsuario: vi.fn(),
    registrar: vi.fn().mockResolvedValue(undefined),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const transacciones = {
    ejecutar: vi.fn(async (trabajo: (tx: never) => Promise<unknown>) => trabajo(TX)),
  };
  const casoDeUso = new ReactivarUseCase(transacciones as never, usuarios, historial, auditoria);
  return { casoDeUso, usuarios, historial, auditoria };
}

describe('ReactivarUseCase', () => {
  it('FR-026 exige un motivo de 5 a 500 caracteres', async () => {
    for (const motivo of ['', 'abcd', 'x'.repeat(501)]) {
      const { casoDeUso, usuarios, auditoria } = preparar();
      await expect(casoDeUso.ejecutar('u1', motivo, actor, ctx)).rejects.toMatchObject({
        codigo: 'VALIDACION',
      });
      expect(usuarios.cambiarEstado).not.toHaveBeenCalled();
      expect(auditoria.registrar).not.toHaveBeenCalled();
    }
  });

  it('VIII reactivar devuelve a ACTIVA si tiene contraseña y a PENDIENTE_ACTIVACION si no', async () => {
    const conClave = preparar(usuarioCon('SUSPENDIDA', '$argon2id$hash'));
    await expect(conClave.casoDeUso.ejecutar('u1', MOTIVO, actor, ctx)).resolves.toMatchObject({
      estado: 'ACTIVA',
    });
    expect(conClave.usuarios.cambiarEstado).toHaveBeenCalledWith('u1', 'ACTIVA', TX);

    const sinClave = preparar(usuarioCon('SUSPENDIDA', null));
    await expect(sinClave.casoDeUso.ejecutar('u1', MOTIVO, actor, ctx)).resolves.toMatchObject({
      estado: 'PENDIENTE_ACTIVACION',
    });
    expect(sinClave.usuarios.cambiarEstado).toHaveBeenCalledWith('u1', 'PENDIENTE_ACTIVACION', TX);
  });

  it('VIII reactivar una cuenta que no está suspendida responde TRANSICION_INVALIDA', async () => {
    for (const estado of ['ACTIVA', 'PENDIENTE_ACTIVACION'] as const) {
      const { casoDeUso, usuarios, historial } = preparar(usuarioCon(estado, null));
      await expect(casoDeUso.ejecutar('u1', MOTIVO, actor, ctx), estado).rejects.toMatchObject({
        codigo: 'TRANSICION_INVALIDA',
      });
      expect(usuarios.cambiarEstado).not.toHaveBeenCalled();
      expect(historial.registrar).not.toHaveBeenCalled();
    }
  });

  it('RB-12 audita CUENTA_REACTIVADA con el motivo y registra account_status_log', async () => {
    const { casoDeUso, historial, auditoria } = preparar();

    await casoDeUso.ejecutar('u1', MOTIVO, actor, ctx);

    expect(historial.registrar).toHaveBeenCalledWith(
      { usuarioId: 'u1', accion: 'REACTIVAR', motivo: MOTIVO, adminId: 'admin-1' },
      TX,
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'CUENTA_REACTIVADA',
        actorId: 'admin-1',
        actorRol: 'ADMIN',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        detalles: { motivo: MOTIVO, estadoNuevo: 'ACTIVA' },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
  });

  it('FR-026 un usuario inexistente responde NO_ENCONTRADO', async () => {
    const { casoDeUso, usuarios } = preparar();
    usuarios.buscarPorIdParaActualizar.mockResolvedValueOnce(null);

    await expect(casoDeUso.ejecutar('nadie', MOTIVO, actor, ctx)).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
    });
  });
});
