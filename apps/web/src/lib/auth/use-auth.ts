'use client';

import { useContext, useSyncExternalStore } from 'react';
import { AuthContext, type AuthContexto, type EstadoSesion } from './auth-provider';

const CARGANDO: EstadoSesion = { estado: 'cargando', usuario: null };
const sinSuscripcion = () => () => {};

/**
 * Sesión actual. Mientras el componente se hidrata devuelve `cargando`, igual que el HTML del servidor: la sesión se
 * recupera en un efecto del navegador y, si un componente se hidrata tarde (dentro de un `Suspense`), ya la encontraría
 * resuelta y su primer render no coincidiría con el HTML (error de hidratación). Tras hidratar devuelve la real.
 */
export function useAuth(): AuthContexto {
  const contexto = useContext(AuthContext);
  const hidratado = useSyncExternalStore(
    sinSuscripcion,
    () => true,
    () => false,
  );
  if (!contexto) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return hidratado ? contexto : { ...contexto, sesion: CARGANDO };
}
