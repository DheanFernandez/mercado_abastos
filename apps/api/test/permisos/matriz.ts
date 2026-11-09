import type { Rol } from '@mercado/shared';

/**
 * Matriz de permisos (FR-030, FR-031, SC-003): cada ruta protegida con los roles que pueden usarla.
 * Cada fase añade las filas de los endpoints que crea. Las rutas públicas (registro, login,
 * refresh, recuperación, activación) y /auth/logout no van aquí.
 * `{id}` se sustituye por el id de un usuario existente.
 */
export interface FilaMatriz {
  metodo: 'get' | 'post' | 'put' | 'patch' | 'delete';
  ruta: string;
  rolesPermitidos: Rol[];
  /** Cuerpo válido, para que un rol permitido no reciba 400 en vez de pasar. */
  cuerpo?: Record<string, unknown>;
}

export const MATRIZ: FilaMatriz[] = [
  // Fase 4 (H2): lectura de usuarios, solo admin (FR-025).
  { metodo: 'get', ruta: '/users', rolesPermitidos: ['ADMIN'] },
  { metodo: 'get', ruta: '/users/{id}', rolesPermitidos: ['ADMIN'] },
  // Fase 7 (H5): alta, corrección, cambio de rol y reenvío de activación, solo admin (FR-031).
  {
    metodo: 'post',
    ruta: '/users',
    rolesPermitidos: ['ADMIN'],
    cuerpo: {
      name: 'Alta de la matriz',
      email: 'alta-matriz@mail.com',
      phone: '987654321',
      role: 'COMERCIANTE',
    },
  },
  {
    metodo: 'patch',
    ruta: '/users/{id}',
    rolesPermitidos: ['ADMIN'],
    cuerpo: { name: 'Nombre corregido' },
  },
  {
    metodo: 'put',
    ruta: '/users/{id}/role',
    rolesPermitidos: ['ADMIN'],
    cuerpo: { role: 'REPARTIDOR' },
  },
  { metodo: 'post', ruta: '/users/{id}/activation-link', rolesPermitidos: ['ADMIN'] },
  // Fase 8 (H6): suspensión y reactivación, solo admin (FR-026, FR-031).
  {
    metodo: 'post',
    ruta: '/users/{id}/suspension',
    rolesPermitidos: ['ADMIN'],
    cuerpo: { reason: 'Motivo de la matriz' },
  },
  {
    metodo: 'post',
    ruta: '/users/{id}/reactivation',
    rolesPermitidos: ['ADMIN'],
    cuerpo: { reason: 'Motivo de la matriz' },
  },
  // Fase 10 (H8): perfil y cambio de contraseña, cualquier usuario autenticado (FR-031): solo 401 sin sesión.
  {
    metodo: 'get',
    ruta: '/me',
    rolesPermitidos: ['CLIENTE', 'COMERCIANTE', 'REPARTIDOR', 'ADMIN'],
  },
  {
    metodo: 'patch',
    ruta: '/me',
    rolesPermitidos: ['CLIENTE', 'COMERCIANTE', 'REPARTIDOR', 'ADMIN'],
    cuerpo: { name: 'Nombre de la matriz' },
  },
  {
    metodo: 'post',
    ruta: '/me/password',
    rolesPermitidos: ['CLIENTE', 'COMERCIANTE', 'REPARTIDOR', 'ADMIN'],
    cuerpo: { currentPassword: 'clave-de-prueba-123', newPassword: 'otra-clave-de-prueba-1' },
  },
];
