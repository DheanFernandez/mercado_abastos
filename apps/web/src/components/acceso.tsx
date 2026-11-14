'use client';

import { Rol } from '@mercado/shared';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth/use-auth';
import { Cargando, Prohibido } from './ui/ui';

/** Pantalla de inicio de cada rol tras iniciar sesión. */
export function inicioDe(rol: Rol): string {
  if (rol === Rol.ADMIN) return '/admin/usuarios';
  // Spec 002 (T068): el comerciante empieza en su puesto.
  if (rol === Rol.COMERCIANTE) return '/mi-puesto';
  return '/perfil';
}

/**
 * Protege una ruta (FR-033): sin sesión → /ingresar; con sesión pero sin el rol → pantalla 403.
 * Es solo ayuda de usabilidad: la API vuelve a comprobar cada petición.
 */
export function RutaProtegida({ roles, children }: { roles?: Rol[]; children: ReactNode }) {
  const { sesion } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (sesion.estado === 'anonimo') router.replace('/ingresar');
  }, [sesion.estado, router]);

  if (sesion.estado !== 'autenticado') return <Cargando />;
  if (roles && !roles.includes(sesion.usuario.role)) return <Prohibido />;
  return <>{children}</>;
}

/** Para ingresar, registro y recuperar: quien ya tiene sesión va directo a su pantalla. */
export function SoloVisitantes({ children }: { children: ReactNode }) {
  const { sesion } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (sesion.estado === 'autenticado') router.replace(inicioDe(sesion.usuario.role));
  }, [sesion, router]);

  if (sesion.estado === 'cargando' || sesion.estado === 'autenticado') return <Cargando />;
  return <>{children}</>;
}
