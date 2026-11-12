import type { EstadoCuenta, Rol } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';
import { SuspenderUseCase } from './suspender.use-case.js';

const AHORA = new Date('2026-10-14T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const actor = { id: 'admin-1', rol: 'ADMIN' as const };
const MOTIVO = 'Cobró dos veces el mismo pedido';

const usuarioCon = (datos: { id?: string; rol?: Rol; estado?: EstadoCuenta } = {}): Usuario => {
  const estado = datos.estado ?? 'ACTIVA';
  return {
    id: datos.id ?? 'u1',
    email: 'rosa@mail.com',
    nombre: 'Rosa Quispe',
    telefono: '987654321',
    rol: datos.rol ?? 'REPARTIDOR',
    estado,
    passwordHash: estado === 'PENDIENTE_ACTIVACION' ? null : '$argon2id$hash',
    creadoVia: 'ADMIN',
    creadoPor: null,
    creadoEn: AHORA,
    activadoEn: null,
    contrasenaCambiadaEn: null,
  };
};

function preparar(objetivo: Usuario = usuarioCon()) {
  const eventos: string[] = [];
  const usuarios = {
    buscarPorId: vi.fn(),
    buscarResumenes: vi.fn(),
    buscarPorIdParaActualizar: vi.fn(async () => {
      eventos.push('bloquear-fila');
      return objetivo;
    }),
    listar: vi.fn(),
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(),
    insertarSiNoExiste: vi.fn(),
    activar: vi.fn(),
    corregir: vi.fn(),
    restablecerContrasena: vi.fn(),
    cambiarRol: vi.fn(),
    cambiarEstado: vi.fn(async (_id: string, estado: EstadoCuenta) => ({ ...objetivo, estado })),
    bloquearGestionDeEstados: vi.fn(async () => {
      eventos.push('bloquear-estados');
    }),
    contarAdminsActivos: vi.fn().mockResolvedValue(1),
  };
  const historial = {
    listarPorUsuario: vi.fn(),
    registrar: vi.fn().mockResolvedValue(undefined),
  };
  const tokens = {
    emitir: vi.fn(),
    consumir: vi.fn(),
    invalidarPendientes: vi.fn().mockResolvedValue(undefined),
  };
  const revocar = {
    revocarTodas: vi.fn().mockResolvedValue(['s1', 's2']),
    limpiarMarcas: vi.fn(async () => {
      eventos.push('limpiar');
    }),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const transacciones = {
    ejecutar: vi.fn(async (trabajo: (tx: never) => Promise<unknown>) => {
      const resultado = await trabajo(TX);
      eventos.push('commit');
      return resultado;
    }),
  };
  const casoDeUso = new SuspenderUseCase(
    transacciones as never,
    usuarios,
    historial,
    tokens,
    revocar as never,
    auditoria,
    { ahora: () => AHORA },
  );
  return { casoDeUso, usuarios, historial, tokens, revocar, auditoria, eventos };
}

/** Comprueba que el caso de uso rechazó sin escribir nada. */
function sinCambios(dobles: ReturnType<typeof preparar>) {
  expect(dobles.usuarios.cambiarEstado).not.toHaveBeenCalled();
  expect(dobles.revocar.revocarTodas).not.toHaveBeenCalled();
  expect(dobles.tokens.invalidarPendientes).not.toHaveBeenCalled();
  expect(dobles.historial.registrar).not.toHaveBeenCalled();
  expect(dobles.auditoria.registrar).not.toHaveBeenCalled();
}

describe('SuspenderUseCase', () => {
  it('FR-026 exige un motivo de 5 a 500 caracteres', async () => {
    for (const motivo of ['', 'abcd', 'x'.repeat(501)]) {
      const dobles = preparar();
      await expect(
        dobles.casoDeUso.ejecutar('u1', motivo, actor, ctx),
        `${motivo.length} caracteres`,
      ).rejects.toMatchObject({ codigo: 'VALIDACION' });
      sinCambios(dobles);
    }
    for (const motivo of ['abcde', 'x'.repeat(500)]) {
      await expect(preparar().casoDeUso.ejecutar('u1', motivo, actor, ctx)).resolves.toBeDefined();
    }
  });

  it('FR-026 un admin no puede suspenderse a sí mismo', async () => {
    const dobles = preparar(usuarioCon({ id: 'admin-1', rol: 'ADMIN' }));

    await expect(dobles.casoDeUso.ejecutar('admin-1', MOTIVO, actor, ctx)).rejects.toMatchObject({
      codigo: 'OPERACION_NO_PERMITIDA',
    });
    sinCambios(dobles);
  });

  it('FR-026 no deja el sistema sin admins activos: bloquea las suspensiones y cuenta los demás admins', async () => {
    const dobles = preparar(usuarioCon({ id: 'admin-2', rol: 'ADMIN' }));
    dobles.usuarios.contarAdminsActivos.mockResolvedValueOnce(0);

    await expect(dobles.casoDeUso.ejecutar('admin-2', MOTIVO, actor, ctx)).rejects.toMatchObject({
      codigo: 'OPERACION_NO_PERMITIDA',
    });
    expect(dobles.usuarios.contarAdminsActivos).toHaveBeenCalledWith('admin-2', TX);
    // El bloqueo común va antes que el de la fila: así no hay interbloqueos (research R11b).
    expect(dobles.eventos.slice(0, 2)).toEqual(['bloquear-estados', 'bloquear-fila']);
    sinCambios(dobles);

    // Con otro admin activo, sí se suspende.
    const otro = preparar(usuarioCon({ id: 'admin-2', rol: 'ADMIN' }));
    await expect(otro.casoDeUso.ejecutar('admin-2', MOTIVO, actor, ctx)).resolves.toMatchObject({
      estado: 'SUSPENDIDA',
    });

    // Si el suspendido no es un admin activo no hace falta contar.
    const repartidor = preparar();
    await repartidor.casoDeUso.ejecutar('u1', MOTIVO, actor, ctx);
    expect(repartidor.usuarios.contarAdminsActivos).not.toHaveBeenCalled();
  });

  it('FR-027 suspender revoca todas las sesiones (SUSPENSION) e invalida los enlaces de activación y recuperación pendientes', async () => {
    const { casoDeUso, usuarios, revocar, tokens, eventos } = preparar();

    const resultado = await casoDeUso.ejecutar('u1', MOTIVO, actor, ctx);

    expect(usuarios.cambiarEstado).toHaveBeenCalledWith('u1', 'SUSPENDIDA', TX);
    expect(revocar.revocarTodas).toHaveBeenCalledWith('u1', 'SUSPENSION', TX);
    // `null`: todos los propósitos (activación y recuperación).
    expect(tokens.invalidarPendientes).toHaveBeenCalledWith('u1', null, AHORA, TX);
    expect(revocar.limpiarMarcas).toHaveBeenCalledWith(['s1', 's2']);
    expect(eventos.slice(-2)).toEqual(['commit', 'limpiar']);
    expect(resultado).toMatchObject({ id: 'u1', estado: 'SUSPENDIDA' });
    expect(resultado).not.toHaveProperty('passwordHash');
  });

  it('VIII suspender una cuenta ya suspendida responde TRANSICION_INVALIDA', async () => {
    const dobles = preparar(usuarioCon({ estado: 'SUSPENDIDA' }));

    await expect(dobles.casoDeUso.ejecutar('u1', MOTIVO, actor, ctx)).rejects.toMatchObject({
      codigo: 'TRANSICION_INVALIDA',
    });
    sinCambios(dobles);
  });

  it('RB-12 audita CUENTA_SUSPENDIDA con el motivo y registra account_status_log', async () => {
    const { casoDeUso, historial, auditoria } = preparar();

    await casoDeUso.ejecutar('u1', MOTIVO, actor, ctx);

    expect(historial.registrar).toHaveBeenCalledWith(
      { usuarioId: 'u1', accion: 'SUSPENDER', motivo: MOTIVO, adminId: 'admin-1' },
      TX,
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'CUENTA_SUSPENDIDA',
        actorId: 'admin-1',
        actorRol: 'ADMIN',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        detalles: { motivo: MOTIVO, sesionesCerradas: 2 },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
  });

  it('FR-026 un usuario inexistente responde NO_ENCONTRADO', async () => {
    const dobles = preparar();
    dobles.usuarios.buscarPorIdParaActualizar.mockResolvedValueOnce(null as never);

    await expect(dobles.casoDeUso.ejecutar('nadie', MOTIVO, actor, ctx)).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
    });
  });
});
