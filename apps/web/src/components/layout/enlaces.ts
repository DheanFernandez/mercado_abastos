import { Rol } from '@mercado/shared';
import type { EstadoSesion } from '@/lib/auth/auth-provider';

export interface EnlaceNav {
  href: string;
  texto: string;
  /** Solo activo en esa ruta exacta (no en sus subrutas). */
  exacto?: boolean;
  testid?: string;
}

/** Enlaces principales de la cabecera según el rol (el cliente no ve el menú de admin, FR-033). */
export function enlacesDe(sesion: EstadoSesion): EnlaceNav[] {
  const rol = sesion.estado === 'autenticado' ? sesion.usuario.role : null;
  if (rol === Rol.ADMIN) {
    return [
      { href: '/admin', texto: 'Inicio', exacto: true },
      { href: '/admin/puestos', texto: 'Puestos' },
      { href: '/admin/sectores', texto: 'Sectores' },
      { href: '/admin/categorias', texto: 'Categorías' },
      { href: '/admin/usuarios', texto: 'Usuarios' },
      { href: '/admin/pedidos', texto: 'Pedidos' },
      { href: '/admin/reembolsos', texto: 'Reembolsos' },
      { href: '/admin/resumen', texto: 'Resumen' },
    ];
  }
  if (rol === Rol.COMERCIANTE) {
    return [
      { href: '/mi-puesto', texto: 'Mi puesto', exacto: true },
      { href: '/mi-puesto/pedidos', texto: 'Pedidos' },
    ];
  }
  if (rol === Rol.REPARTIDOR) {
    return [
      { href: '/entregas/disponibles', texto: 'Disponibles' },
      { href: '/entregas', texto: 'Mis entregas', exacto: true },
    ];
  }
  const compra: EnlaceNav[] = [
    { href: '/', texto: 'Inicio', exacto: true },
    { href: '/catalogo', texto: 'Catálogo', testid: 'nav-catalogo' },
  ];
  if (rol === Rol.CLIENTE) compra.push({ href: '/pedidos', texto: 'Mis pedidos' });
  return compra;
}

/** Los compradores (invitado y cliente) ven el carrito con su contador. */
export function veCarrito(sesion: EstadoSesion): boolean {
  return (
    sesion.estado === 'anonimo' ||
    (sesion.estado === 'autenticado' && sesion.usuario.role === Rol.CLIENTE)
  );
}
