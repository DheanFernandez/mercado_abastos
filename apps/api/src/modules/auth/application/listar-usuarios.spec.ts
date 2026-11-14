import type { Usuario } from '../domain/usuario.js';
import { ListarUsuariosUseCase } from './listar-usuarios.use-case.js';
import { VerUsuarioUseCase } from './ver-usuario.use-case.js';

const FECHA = new Date('2026-10-11T12:00:00Z');

const usuario = (id: string): Usuario => ({
  id,
  email: `${id}@mail.com`,
  nombre: 'Ana',
  telefono: '987654321',
  rol: 'COMERCIANTE',
  estado: 'ACTIVA',
  passwordHash: '$argon2id$secreto',
  creadoVia: 'ADMIN',
  creadoPor: null,
  creadoEn: FECHA,
  activadoEn: FECHA,
  contrasenaCambiadaEn: null,
});

function repositorio() {
  return {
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
    buscarPorEmail: vi.fn(),
    insertar: vi.fn(),
    listar: vi.fn().mockResolvedValue({ items: [usuario('u1'), usuario('u2')], total: 42 }),
  };
}

describe('ListarUsuariosUseCase', () => {
  it('FR-025 filtra por texto en nombre o email sin distinguir mayúsculas, por rol y por estado, paginado', async () => {
    const usuarios = repositorio();
    const casoDeUso = new ListarUsuariosUseCase(usuarios);

    const pagina = await casoDeUso.ejecutar({
      q: 'Ana',
      role: 'COMERCIANTE',
      status: 'ACTIVA',
      page: 3,
      pageSize: 10,
    });

    // El repositorio compara con ILIKE (sin distinguir mayúsculas); ver users-lectura.e2e-spec.
    expect(usuarios.listar).toHaveBeenCalledWith({
      texto: 'Ana',
      rol: 'COMERCIANTE',
      estado: 'ACTIVA',
      desplazamiento: 20,
      limite: 10,
    });
    expect(pagina).toMatchObject({ total: 42, page: 3, pageSize: 10 });
    expect(pagina.items.map((u) => u.id)).toEqual(['u1', 'u2']);
  });

  it('FR-025 nunca devuelve password_hash', async () => {
    const pagina = await new ListarUsuariosUseCase(repositorio()).ejecutar({
      q: undefined,
      page: 1,
      pageSize: 20,
    });

    for (const item of pagina.items) {
      expect(item).not.toHaveProperty('passwordHash');
      expect(JSON.stringify(item)).not.toContain('argon2');
    }
  });
});

describe('VerUsuarioUseCase', () => {
  const historial = { listarPorUsuario: vi.fn(), registrar: vi.fn() };

  it('FR-026 el detalle incluye el historial de suspensiones y reactivaciones (vacío si no hay)', async () => {
    const usuarios = repositorio();
    usuarios.buscarPorId.mockResolvedValue(usuario('u1'));
    const entradas = [
      { accion: 'SUSPENDER', motivo: 'Fraude reportado', adminId: 'a1', fecha: FECHA },
      { accion: 'REACTIVAR', motivo: 'Aclarado con el puesto', adminId: 'a1', fecha: FECHA },
    ];
    historial.listarPorUsuario.mockResolvedValueOnce(entradas).mockResolvedValueOnce([]);
    const casoDeUso = new VerUsuarioUseCase(usuarios, historial);

    const conHistorial = await casoDeUso.ejecutar('u1');
    expect(conHistorial.historial).toEqual(entradas);
    expect(conHistorial.usuario).not.toHaveProperty('passwordHash');

    expect((await casoDeUso.ejecutar('u1')).historial).toEqual([]);
  });

  it('responde NO_ENCONTRADO si el usuario no existe', async () => {
    const usuarios = repositorio();
    usuarios.buscarPorId.mockResolvedValue(null);

    await expect(new VerUsuarioUseCase(usuarios, historial).ejecutar('x')).rejects.toMatchObject({
      codigo: 'NO_ENCONTRADO',
    });
  });
});
