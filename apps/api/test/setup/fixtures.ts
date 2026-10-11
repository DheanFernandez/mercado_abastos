import { randomUUID } from 'node:crypto';
import type { EstadoCuenta, Rol } from '@mercado/shared';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '../../src/modules/auth/application/ports/password-hasher.js';
import {
  USUARIOS_REPOSITORY,
  type UsuariosRepository,
} from '../../src/modules/auth/application/ports/usuarios.repository.js';
import type { Usuario } from '../../src/modules/auth/domain/usuario.js';
import type { AppPrueba } from './test-app.js';

export const CONTRASENA = 'clave-de-prueba-123';

const hashes = new WeakMap<AppPrueba, Promise<string>>();

/** Hash de CONTRASENA calculado una sola vez por app (argon2 es lento a propósito). */
function hashDe(t: AppPrueba): Promise<string> {
  let hash = hashes.get(t);
  if (!hash) {
    hash = t.app.get<PasswordHasher>(PASSWORD_HASHER).hashear(CONTRASENA);
    hashes.set(t, hash);
  }
  return hash;
}

export const emailUnico = (prefijo = 'u') => `${prefijo}-${randomUUID()}@mail.com`;

/** Inserta un usuario directamente con el repositorio, con la contraseña CONTRASENA. */
export async function crearUsuario(
  t: AppPrueba,
  datos: { rol?: Rol; estado?: EstadoCuenta; email?: string } = {},
): Promise<Usuario> {
  const rol = datos.rol ?? 'CLIENTE';
  const estado = datos.estado ?? 'ACTIVA';
  return t.app.get<UsuariosRepository>(USUARIOS_REPOSITORY).insertar({
    email: datos.email ?? emailUnico(rol.toLowerCase()),
    nombre: 'Persona de prueba',
    telefono: '987654321',
    rol,
    estado,
    passwordHash: estado === 'PENDIENTE_ACTIVACION' ? null : await hashDe(t),
    creadoVia: rol === 'CLIENTE' ? 'AUTORREGISTRO' : 'ADMIN',
    creadoPor: null,
    activadoEn: estado === 'PENDIENTE_ACTIVACION' ? null : new Date(),
  });
}
