import { randomBytes, randomUUID } from 'node:crypto';
import { ROLES, type EstadoCuenta, type Rol } from '@mercado/shared';
import { RELOJ, type Reloj } from '../../src/modules/auth/application/ports/reloj.js';
import {
  SESIONES_REPOSITORY,
  type SesionesRepository,
} from '../../src/modules/auth/application/ports/sesiones.repository.js';
import {
  TOKEN_SERVICE,
  type TokenService,
} from '../../src/modules/auth/application/ports/token.service.js';
import { nuevaSesion } from '../../src/modules/auth/domain/sesion.js';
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

const POLITICA = {
  inactividadAdminSegundos: 1800,
  inactividadRestoSegundos: 604800,
  duracionMaximaSegundos: 2592000,
};

export interface SesionDePrueba {
  usuario: Usuario;
  token: string;
  sesionId: string;
  /** Cabecera lista para `.set(...)`. */
  auth: { Authorization: string };
}

/**
 * Usuario del rol pedido con una sesión abierta y su access token, creados directamente con los
 * repositorios (sin pasar por el login, para no gastar límites ni auditoría).
 */
export async function sesionDe(
  t: AppPrueba,
  rol: Rol,
  datos: { estado?: EstadoCuenta } = {},
): Promise<SesionDePrueba> {
  const usuario = await crearUsuario(t, { rol, estado: datos.estado });
  const ahora = t.app.get<Reloj>(RELOJ).ahora();
  const sesion = nuevaSesion({
    id: randomUUID(),
    usuarioId: usuario.id,
    rol,
    ahora,
    politica: POLITICA,
  });
  await t.app.get<SesionesRepository>(SESIONES_REPOSITORY).crear({
    sesion,
    refreshToken: randomBytes(32).toString('base64url'),
    ip: null,
    userAgent: null,
  });
  const { token } = await t.app
    .get<TokenService>(TOKEN_SERVICE)
    .firmar({ usuarioId: usuario.id, sesionId: sesion.id, rol });
  return { usuario, token, sesionId: sesion.id, auth: { Authorization: `Bearer ${token}` } };
}

/** Una sesión de cada rol. */
export async function sesionesPorRol(t: AppPrueba): Promise<Record<Rol, SesionDePrueba>> {
  const [CLIENTE, COMERCIANTE, REPARTIDOR, ADMIN] = await Promise.all(
    ROLES.map((rol) => sesionDe(t, rol)),
  );
  return { CLIENTE: CLIENTE!, COMERCIANTE: COMERCIANTE!, REPARTIDOR: REPARTIDOR!, ADMIN: ADMIN! };
}

/**
 * Huella de los datos de negocio (todo salvo audit_log y la actividad de las sesiones), para
 * comprobar que una petición rechazada no cambió nada (FR-030).
 */
export async function huellaDelSistema(t: AppPrueba): Promise<string> {
  const [fila] = await t.sql<{ huella: string }[]>`
    select md5(concat_ws('|',
      (select string_agg(row_to_json(u)::text, ',' order by u.id) from users u),
      (select string_agg(concat(s.id, s.revoked_at, s.revoke_reason), ',' order by s.id) from auth_sessions s),
      (select string_agg(row_to_json(r)::text, ',' order by r.id) from auth_refresh_tokens r),
      (select string_agg(row_to_json(o)::text, ',' order by o.id) from auth_one_time_tokens o),
      (select string_agg(row_to_json(l)::text, ',' order by l.id) from account_status_log l),
      (select string_agg(row_to_json(x)::text, ',' order by x.id) from sectors x),
      (select string_agg(row_to_json(p)::text, ',' order by p.id) from stalls p),
      (select string_agg(row_to_json(h)::text, ',' order by h.id) from stall_status_log h),
      (select string_agg(row_to_json(a)::text, ',' order by a.id) from stall_assignments a),
      (select string_agg(row_to_json(st)::text, ',' order by st.stall_id) from stores st),
      (select string_agg(row_to_json(c)::text, ',' order by c.id) from categories c),
      (select string_agg(row_to_json(pr)::text, ',' order by pr.id) from products pr),
      (select string_agg(row_to_json(im)::text, ',' order by im.id) from product_images im)
    )) as huella`;
  return fila!.huella;
}
