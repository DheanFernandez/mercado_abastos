import type { Rol } from '@mercado/shared';

/**
 * Matriz de permisos (FR-030, FR-031, SC-003): cada ruta protegida con los roles que pueden usarla.
 * Cada fase añade las filas de los endpoints que crea. Las rutas públicas (registro, login,
 * refresh, recuperación, activación) y /auth/logout no van aquí.
 * `{id}` se sustituye por el id de un usuario existente.
 */
/** Ids de los recursos sobre los que actúan las filas, creados en el `beforeAll` del arnés. */
export interface IdsObjetivo {
  usuario: string;
  sector: string;
  puesto: string;
  /** Puesto asociado al comerciante que hace la petición (RB-01, spec 002). */
  puestoPropio: string;
}

export interface FilaMatriz {
  metodo: 'get' | 'post' | 'put' | 'patch' | 'delete';
  ruta: string;
  rolesPermitidos: Rol[];
  /** Por qué id se sustituye `{id}` (por defecto, un usuario: filas de la 001). */
  objetivo?: keyof IdsObjetivo;
  /** Cuerpo válido, para que un rol permitido no reciba 400 en vez de pasar. */
  cuerpo?: Record<string, unknown> | ((ids: IdsObjetivo) => Record<string, unknown>);
}

const SEMANA = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO'];

/** Horario de 7 días cerrados, cuerpo válido para las filas de la tienda. */
export const HORARIO_CERRADO = SEMANA.map((day) => ({ day, closed: true }));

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
  // Spec 002, fase 3 (H1): sectores, puestos, estado y plano, solo admin (FR-027).
  { metodo: 'get', ruta: '/sectors', rolesPermitidos: ['ADMIN'] },
  {
    metodo: 'post',
    ruta: '/sectors',
    rolesPermitidos: ['ADMIN'],
    cuerpo: { name: 'Sector de la matriz' },
  },
  {
    metodo: 'patch',
    ruta: '/sectors/{id}',
    objetivo: 'sector',
    rolesPermitidos: ['ADMIN'],
    cuerpo: { description: 'Descripción de la matriz' },
  },
  { metodo: 'delete', ruta: '/sectors/{id}', objetivo: 'sector', rolesPermitidos: ['ADMIN'] },
  { metodo: 'get', ruta: '/stalls', rolesPermitidos: ['ADMIN'] },
  {
    metodo: 'post',
    ruta: '/stalls',
    rolesPermitidos: ['ADMIN'],
    cuerpo: (ids) => ({ code: 'MATRIZ-1', sectorId: ids.sector, number: 'M1' }),
  },
  { metodo: 'get', ruta: '/stalls/{id}', objetivo: 'puesto', rolesPermitidos: ['ADMIN'] },
  {
    metodo: 'patch',
    ruta: '/stalls/{id}',
    objetivo: 'puesto',
    rolesPermitidos: ['ADMIN'],
    cuerpo: { number: 'M2' },
  },
  {
    metodo: 'put',
    ruta: '/stalls/{id}/status',
    objetivo: 'puesto',
    rolesPermitidos: ['ADMIN'],
    cuerpo: { status: 'SUSPENDIDO', reason: 'Motivo de la matriz' },
  },
  // Spec 002, fase 4 (H2): asociación e historial, solo admin (FR-027). Para el admin, asociar un
  // usuario CLIENTE responde 409 (no 401/403): lo que se prueba aquí es el permiso.
  {
    metodo: 'put',
    ruta: '/stalls/{id}/merchant',
    objetivo: 'puesto',
    rolesPermitidos: ['ADMIN'],
    cuerpo: (ids) => ({ merchantId: ids.usuario }),
  },
  {
    metodo: 'get',
    ruta: '/stalls/{id}/assignments',
    objetivo: 'puesto',
    rolesPermitidos: ['ADMIN'],
  },
  // Spec 002, fase 6 (H4): mis puestos y mi tienda, solo el comerciante asociado (FR-027). Para el
  // rol permitido, `{id}` es un puesto propio: así no recibe el 403 de RB-01 (que prueba
  // rb01-aislamiento.e2e-spec.ts).
  { metodo: 'get', ruta: '/me/stalls', rolesPermitidos: ['COMERCIANTE'] },
  {
    metodo: 'get',
    ruta: '/me/stalls/{id}',
    objetivo: 'puestoPropio',
    rolesPermitidos: ['COMERCIANTE'],
  },
  {
    metodo: 'get',
    ruta: '/me/stalls/{id}/store',
    objetivo: 'puestoPropio',
    rolesPermitidos: ['COMERCIANTE'],
  },
  {
    metodo: 'put',
    ruta: '/me/stalls/{id}/store',
    objetivo: 'puestoPropio',
    rolesPermitidos: ['COMERCIANTE'],
    cuerpo: { name: 'Tienda de la matriz', description: null, hours: HORARIO_CERRADO },
  },
  {
    metodo: 'put',
    ruta: '/me/stalls/{id}/store/open',
    objetivo: 'puestoPropio',
    rolesPermitidos: ['COMERCIANTE'],
    cuerpo: { isOpen: true },
  },
];
