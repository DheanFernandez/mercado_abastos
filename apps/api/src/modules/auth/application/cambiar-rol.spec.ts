import type { EstadoCuenta, Rol } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';
import { CambiarRolUseCase } from './cambiar-rol.use-case.js';
import { RegistroRestriccionesRol } from './registro-restricciones-rol.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const actor = { id: 'admin-1', rol: 'ADMIN' as const };

const usuarioCon = (rol: Rol, id = 'u1', estado: EstadoCuenta = 'ACTIVA'): Usuario => ({
  id,
  email: 'rosa@mail.com',
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol,
  estado,
  passwordHash: '$argon2id$hash',
  creadoVia: rol === 'CLIENTE' ? 'AUTORREGISTRO' : 'ADMIN',
  creadoPor: null,
  creadoEn: AHORA,
  activadoEn: AHORA,
  contrasenaCambiadaEn: null,
});

function preparar(
  rolActual: Rol = 'COMERCIANTE',
  id = 'u1',
  estado: EstadoCuenta = 'ACTIVA',
  restricciones = new RegistroRestriccionesRol(),
) {
  const eventos: string[] = [];
  const usuarios = {
    buscarPorId: vi.fn(),
    buscarResumenes: vi.fn(),
    buscarPorIdParaActualizar: vi.fn(async () => {
      eventos.push('fila');
      return usuarioCon(rolActual, id, estado);
    }),
    listar: vi.fn(),
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(),
    insertarSiNoExiste: vi.fn(),
    cambiarEstado: vi.fn(),
    bloquearGestionDeEstados: vi.fn(async () => {
      eventos.push('bloqueo');
    }),
    contarAdminsActivos: vi.fn().mockResolvedValue(1),
    activar: vi.fn(),
    corregir: vi.fn(),
    restablecerContrasena: vi.fn(),
    cambiarRol: vi.fn(async (_id: string, rol: Rol) => usuarioCon(rol, id, estado)),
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
  const casoDeUso = new CambiarRolUseCase(
    transacciones as never,
    usuarios,
    revocar as never,
    auditoria,
    restricciones,
  );
  return { casoDeUso, usuarios, revocar, auditoria, eventos };
}

describe('CambiarRolUseCase', () => {
  it('FR-024 FR-016 cambiar el rol revoca todas las sesiones (CAMBIO_ROL) y audita ROL_CAMBIADO con rolAnterior y rolNuevo', async () => {
    const { casoDeUso, usuarios, revocar, auditoria, eventos } = preparar('COMERCIANTE');

    const resultado = await casoDeUso.ejecutar('u1', 'REPARTIDOR', actor, ctx);

    expect(usuarios.buscarPorIdParaActualizar).toHaveBeenCalledWith('u1', TX);
    expect(usuarios.cambiarRol).toHaveBeenCalledWith('u1', 'REPARTIDOR', TX);
    expect(revocar.revocarTodas).toHaveBeenCalledWith('u1', 'CAMBIO_ROL', TX);
    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'ROL_CAMBIADO',
        actorId: 'admin-1',
        actorRol: 'ADMIN',
        entidadTipo: 'USUARIO',
        entidadId: 'u1',
        resultado: 'OK',
        detalles: { rolAnterior: 'COMERCIANTE', rolNuevo: 'REPARTIDOR', sesionesCerradas: 2 },
        ip: '181.65.10.20',
        requestId: 'req-1',
      },
      TX,
    );
    // Las marcas sess:{sid} se borran después del commit.
    expect(revocar.limpiarMarcas).toHaveBeenCalledWith(['s1', 's2']);
    expect(eventos).toEqual(['bloqueo', 'fila', 'commit', 'limpiar']);
    expect(resultado).toMatchObject({ id: 'u1', rol: 'REPARTIDOR' });
    expect(resultado).not.toHaveProperty('passwordHash');
  });

  it('FR-024 rechaza el cambio de un CLIENTE, el propio rol o hacia CLIENTE sin tocar nada', async () => {
    const casos = [
      { rolActual: 'CLIENTE' as const, id: 'u1', rolNuevo: 'ADMIN' as const },
      { rolActual: 'ADMIN' as const, id: 'admin-1', rolNuevo: 'COMERCIANTE' as const },
      { rolActual: 'REPARTIDOR' as const, id: 'u1', rolNuevo: 'CLIENTE' as never },
    ];
    for (const caso of casos) {
      const { casoDeUso, usuarios, revocar, auditoria } = preparar(caso.rolActual, caso.id);
      await expect(
        casoDeUso.ejecutar(caso.id, caso.rolNuevo, actor, ctx),
        JSON.stringify(caso),
      ).rejects.toMatchObject({ codigo: 'OPERACION_NO_PERMITIDA' });
      expect(usuarios.cambiarRol).not.toHaveBeenCalled();
      expect(revocar.revocarTodas).not.toHaveBeenCalled();
      expect(auditoria.registrar).not.toHaveBeenCalled();
    }
  });

  it('FR-024 asignar el mismo rol no cambia nada ni cierra sesiones', async () => {
    const { casoDeUso, usuarios, revocar, auditoria } = preparar('REPARTIDOR');

    await expect(casoDeUso.ejecutar('u1', 'REPARTIDOR', actor, ctx)).resolves.toMatchObject({
      rol: 'REPARTIDOR',
    });
    expect(usuarios.cambiarRol).not.toHaveBeenCalled();
    expect(revocar.revocarTodas).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('FR-024 un usuario inexistente responde NO_ENCONTRADO', async () => {
    const { casoDeUso, usuarios } = preparar();
    usuarios.buscarPorIdParaActualizar.mockResolvedValueOnce(null as never);

    await expect(casoDeUso.ejecutar('nadie', 'ADMIN', actor, ctx)).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
    });
  });

  it('FR-024 degradar al último admin activo responde OPERACION_NO_PERMITIDA sin cambiar nada ni auditar', async () => {
    for (const rolNuevo of ['COMERCIANTE', 'REPARTIDOR'] as const) {
      const { casoDeUso, usuarios, revocar, auditoria } = preparar('ADMIN');
      usuarios.contarAdminsActivos.mockResolvedValueOnce(0);

      await expect(casoDeUso.ejecutar('u1', rolNuevo, actor, ctx), rolNuevo).rejects.toMatchObject({
        codigo: 'OPERACION_NO_PERMITIDA',
        message: expect.stringMatching(/último admin activo/),
      });
      expect(usuarios.contarAdminsActivos).toHaveBeenCalledWith('u1', TX);
      expect(usuarios.cambiarRol).not.toHaveBeenCalled();
      expect(revocar.revocarTodas).not.toHaveBeenCalled();
      expect(revocar.limpiarMarcas).not.toHaveBeenCalled();
      expect(auditoria.registrar).not.toHaveBeenCalled();
    }
  });

  it('FR-024 toma el bloqueo común de R11b antes del bloqueo de la fila y solo cuenta admins si se degrada a un admin ACTIVA', async () => {
    const casos = [
      { rolActual: 'ADMIN', estado: 'ACTIVA', rolNuevo: 'COMERCIANTE', cuenta: true },
      { rolActual: 'ADMIN', estado: 'ACTIVA', rolNuevo: 'REPARTIDOR', cuenta: true },
      { rolActual: 'ADMIN', estado: 'SUSPENDIDA', rolNuevo: 'COMERCIANTE', cuenta: false },
      { rolActual: 'ADMIN', estado: 'PENDIENTE_ACTIVACION', rolNuevo: 'REPARTIDOR', cuenta: false },
      { rolActual: 'COMERCIANTE', estado: 'ACTIVA', rolNuevo: 'ADMIN', cuenta: false },
      { rolActual: 'REPARTIDOR', estado: 'ACTIVA', rolNuevo: 'COMERCIANTE', cuenta: false },
      { rolActual: 'ADMIN', estado: 'ACTIVA', rolNuevo: 'ADMIN', cuenta: false },
    ] as const;
    for (const caso of casos) {
      const { casoDeUso, usuarios, eventos } = preparar(caso.rolActual, 'u1', caso.estado);

      await casoDeUso.ejecutar('u1', caso.rolNuevo, actor, ctx);

      expect(usuarios.bloquearGestionDeEstados, JSON.stringify(caso)).toHaveBeenCalledWith(TX);
      expect(eventos.slice(0, 2), JSON.stringify(caso)).toEqual(['bloqueo', 'fila']);
      expect(usuarios.contarAdminsActivos.mock.calls.length, JSON.stringify(caso)).toBe(
        caso.cuenta ? 1 : 0,
      );
    }
  });

  it('FR-016 R2 de la 002 las restricciones registradas se comprueban con la transacción, después del bloqueo de la fila y antes de cambiar el rol', async () => {
    const restricciones = new RegistroRestriccionesRol();
    const llamadas: unknown[] = [];
    const preparado = preparar('COMERCIANTE', 'u1', 'ACTIVA', restricciones);
    restricciones.registrar('prueba', async (datos, tx) => {
      llamadas.push([datos, tx]);
      preparado.eventos.push('restriccion');
      return null;
    });

    await preparado.casoDeUso.ejecutar('u1', 'REPARTIDOR', actor, ctx);

    expect(llamadas).toEqual([
      [{ usuarioId: 'u1', rolActual: 'COMERCIANTE', rolNuevo: 'REPARTIDOR' }, TX],
    ]);
    expect(preparado.eventos).toEqual(['bloqueo', 'fila', 'restriccion', 'commit', 'limpiar']);
    expect(preparado.usuarios.cambiarRol).toHaveBeenCalled();
  });

  it('FR-016 si una restricción falla, el cambio se rechaza con OPERACION_NO_PERMITIDA y su regla, sin cambiar el rol, cerrar sesiones ni auditar', async () => {
    const restricciones = new RegistroRestriccionesRol();
    restricciones.registrar('mercado', async () => ({
      regla: 'COMERCIANTE_CON_PUESTOS',
      mensaje: 'Quita primero al comerciante de sus puestos.',
    }));
    const { casoDeUso, usuarios, revocar, auditoria } = preparar(
      'COMERCIANTE',
      'u1',
      'ACTIVA',
      restricciones,
    );

    await expect(casoDeUso.ejecutar('u1', 'REPARTIDOR', actor, ctx)).rejects.toMatchObject({
      codigo: 'OPERACION_NO_PERMITIDA',
      message: 'Quita primero al comerciante de sus puestos.',
      details: { regla: 'COMERCIANTE_CON_PUESTOS' },
    });
    expect(usuarios.cambiarRol).not.toHaveBeenCalled();
    expect(revocar.revocarTodas).not.toHaveBeenCalled();
    expect(revocar.limpiarMarcas).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('FR-016 asignar el mismo rol no ejecuta las restricciones', async () => {
    const restricciones = new RegistroRestriccionesRol();
    const restriccion = vi.fn().mockResolvedValue(null);
    restricciones.registrar('prueba', restriccion);
    const { casoDeUso } = preparar('COMERCIANTE', 'u1', 'ACTIVA', restricciones);

    await casoDeUso.ejecutar('u1', 'COMERCIANTE', actor, ctx);

    expect(restriccion).not.toHaveBeenCalled();
  });
});
