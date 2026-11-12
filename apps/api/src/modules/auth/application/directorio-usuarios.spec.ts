import type { DbTx } from '../../../database/transaction.js';
import type { Usuario } from '../domain/usuario.js';
import { DirectorioUsuarios } from './directorio-usuarios.service.js';
import type { UsuariosRepository } from './ports/usuarios.repository.js';

const TX = {} as DbTx;

function usuario(datos: Partial<Usuario> = {}): Usuario {
  return {
    id: 'u-1',
    email: 'rosa@mail.com',
    nombre: 'Rosa Mamani',
    telefono: '987654321',
    rol: 'COMERCIANTE',
    estado: 'ACTIVA',
    passwordHash: '$argon2id$x',
    creadoVia: 'ADMIN',
    creadoPor: null,
    creadoEn: new Date(),
    activadoEn: new Date(),
    contrasenaCambiadaEn: null,
    ...datos,
  };
}

function repo(parcial: Partial<UsuariosRepository>): UsuariosRepository {
  return parcial as UsuariosRepository;
}

describe('DirectorioUsuarios (puerta pública de auth para otros módulos, research R2 de la 002)', () => {
  it('R2 bloquearParaAsociar bloquea la fila del usuario con la transacción recibida y devuelve rol y estado', async () => {
    const llamadas: [string, DbTx][] = [];
    const directorio = new DirectorioUsuarios(
      repo({
        buscarPorIdParaActualizar: async (id, tx) => {
          llamadas.push([id, tx]);
          return usuario({ id, estado: 'PENDIENTE_ACTIVACION' });
        },
      }),
    );
    await expect(directorio.bloquearParaAsociar('u-7', TX)).resolves.toEqual({
      id: 'u-7',
      rol: 'COMERCIANTE',
      estado: 'PENDIENTE_ACTIVACION',
    });
    expect(llamadas).toEqual([['u-7', TX]]);
  });

  it('R2 bloquearParaAsociar devuelve null si el usuario no existe', async () => {
    const directorio = new DirectorioUsuarios(
      repo({ buscarPorIdParaActualizar: async () => null }),
    );
    await expect(directorio.bloquearParaAsociar('nadie', TX)).resolves.toBeNull();
  });

  it('R2 resumenes devuelve nombre, email y estado de varios usuarios en una sola llamada y nunca el hash', async () => {
    let llamadas = 0;
    const directorio = new DirectorioUsuarios(
      repo({
        buscarResumenes: async (ids) => {
          llamadas += 1;
          return ids.map((id) => ({
            id,
            nombre: `N ${id}`,
            email: `${id}@mail.com`,
            estado: 'ACTIVA',
          }));
        },
      }),
    );
    const resumenes = await directorio.resumenes(['a', 'b', 'a']);
    expect(llamadas).toBe(1);
    expect(resumenes.get('a')).toEqual({
      id: 'a',
      nombre: 'N a',
      email: 'a@mail.com',
      estado: 'ACTIVA',
    });
    expect(resumenes.size).toBe(2);
    expect(JSON.stringify([...resumenes.values()])).not.toContain('argon2');
  });

  it('R2 resumenes con una lista vacía no consulta el repositorio', async () => {
    const directorio = new DirectorioUsuarios(
      repo({
        buscarResumenes: async () => {
          throw new Error('no debía llamarse');
        },
      }),
    );
    await expect(directorio.resumenes([])).resolves.toEqual(new Map());
  });
});
