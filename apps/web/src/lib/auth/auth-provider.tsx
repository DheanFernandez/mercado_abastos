'use client';

import type {
  ActivarInput,
  LoginInput,
  RegistroInput,
  SesionResponse,
  Usuario,
} from '@mercado/shared';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, guardarAccessToken, registrarPerdidaDeSesion, renovarSesion } from './api-client';

export type EstadoSesion =
  | { estado: 'cargando'; usuario: null }
  | { estado: 'anonimo'; usuario: null }
  | { estado: 'autenticado'; usuario: Usuario };

export interface AuthContexto {
  sesion: EstadoSesion;
  ingresar(datos: LoginInput): Promise<void>;
  registrar(datos: RegistroInput): Promise<void>;
  activar(datos: ActivarInput): Promise<void>;
  salir(): Promise<void>;
  /** Actualiza el usuario en memoria tras editar el perfil. */
  actualizarUsuario(usuario: Usuario): void;
}

export const AuthContext = createContext<AuthContexto | null>(null);

const ANONIMO: EstadoSesion = { estado: 'anonimo', usuario: null };

/** Sesión en memoria; al montar la recupera con la cookie de refresh (así la recarga no la pierde). */
export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [sesion, setSesion] = useState<EstadoSesion>({ estado: 'cargando', usuario: null });

  const abrir = useCallback((r: SesionResponse) => {
    guardarAccessToken(r.accessToken);
    setSesion({ estado: 'autenticado', usuario: r.user });
  }, []);

  useEffect(() => {
    registrarPerdidaDeSesion(() => {
      setSesion(ANONIMO);
      router.replace('/ingresar');
    });
    let activo = true;
    renovarSesion().then(
      (r) => activo && abrir(r),
      () => activo && setSesion(ANONIMO),
    );
    return () => {
      activo = false;
    };
  }, [abrir, router]);

  const valor = useMemo<AuthContexto>(() => {
    const publica = (ruta: string) => async (cuerpo: unknown) =>
      abrir(await api<SesionResponse>(ruta, { metodo: 'POST', cuerpo, autenticada: false }));
    return {
      sesion,
      ingresar: publica('/auth/login'),
      registrar: publica('/auth/register'),
      activar: publica('/auth/activate'),
      salir: async () => {
        try {
          await api('/auth/logout', { metodo: 'POST' });
        } catch {
          // Aunque falle la red, la sesión local se cierra.
        }
        guardarAccessToken(null);
        setSesion(ANONIMO);
        router.replace('/ingresar');
      },
      actualizarUsuario: (usuario) =>
        setSesion((s) => (s.estado === 'autenticado' ? { estado: 'autenticado', usuario } : s)),
    };
  }, [sesion, abrir, router]);

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}
