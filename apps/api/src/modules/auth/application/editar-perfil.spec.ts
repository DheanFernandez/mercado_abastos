import { perfilSchema } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';
import { EditarPerfilUseCase } from './editar-perfil.use-case.js';
import { VerPerfilUseCase } from './ver-perfil.use-case.js';

const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const ACTUAL: Usuario = {
  id: 'u1',
  email: 'rosa@mail.com',
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol: 'CLIENTE',
  estado: 'ACTIVA',
  passwordHash: '$argon2id$hash',
  creadoVia: 'AUTORREGISTRO',
  creadoPor: null,
  creadoEn: new Date('2026-11-01T12:00:00Z'),
  activadoEn: new Date('2026-11-01T12:00:00Z'),
  contrasenaCambiadaEn: null,
};

function preparar(usuario: Usuario | null = ACTUAL) {
  const usuarios = {
    buscarPorId: vi.fn().mockResolvedValue(usuario),
    buscarResumenes: vi.fn(),
    buscarPorIdParaActualizar: vi.fn().mockResolvedValue(usuario),
    corregir: vi.fn(async (_id: string, campos: object) => ({ ...ACTUAL, ...campos })),
  };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const transacciones = {
    ejecutar: vi.fn(async (trabajo: (tx: never) => Promise<unknown>) => trabajo(TX)),
  };
  const editar = new EditarPerfilUseCase(transacciones as never, usuarios as never, auditoria);
  const ver = new VerPerfilUseCase(usuarios as never);
  return { editar, ver, usuarios, auditoria };
}

describe('perfil (H8)', () => {
  it('FR-028 ver el perfil devuelve nombre, email, teléfono y rol, sin el hash de la contraseña', async () => {
    const { ver } = preparar();

    const perfil = await ver.ejecutar('u1');

    expect(perfil).toMatchObject({ nombre: 'Rosa Quispe', email: 'rosa@mail.com', rol: 'CLIENTE' });
    expect(perfil).not.toHaveProperty('passwordHash');
  });

  it('FR-028 edita nombre y teléfono y audita el cambio con antes y después', async () => {
    const { editar, usuarios, auditoria } = preparar();

    const perfil = await editar.ejecutar('u1', { name: 'Rosa Q.', phone: '912345678' }, ctx);

    expect(usuarios.corregir).toHaveBeenCalledWith(
      'u1',
      { nombre: 'Rosa Q.', telefono: '912345678' },
      TX,
    );
    expect(perfil).toMatchObject({ nombre: 'Rosa Q.', telefono: '912345678' });
    // RB-12: el actor es el propio usuario y la auditoría va en la misma transacción.
    expect(auditoria.registrar).toHaveBeenCalledWith(
      {
        accion: 'USUARIO_CORREGIDO',
        actorId: 'u1',
        actorRol: 'CLIENTE',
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

  it('FR-028 un dato igual al actual no cambia nada ni se audita', async () => {
    const { editar, usuarios, auditoria } = preparar();

    await editar.ejecutar('u1', { name: 'Rosa Quispe' }, ctx);

    expect(usuarios.corregir).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('FR-028 rechaza email o rol en la entrada (esquema estricto) y exige algún dato', () => {
    for (const cuerpo of [
      { email: 'otro@mail.com' },
      { role: 'ADMIN' },
      { id: 'u2' },
      { name: 'Rosa Q.', status: 'ACTIVA' },
      {},
    ]) {
      expect(perfilSchema.safeParse(cuerpo).success, JSON.stringify(cuerpo)).toBe(false);
    }
    expect(perfilSchema.safeParse({ name: 'Rosa Q.' }).success).toBe(true);
  });
});
