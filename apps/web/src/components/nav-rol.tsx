'use client';

import { Rol } from '@mercado/shared';
import Link from 'next/link';
import { useAuth } from '@/lib/auth/use-auth';

/** Navegación superior según el rol (FR-033): el cliente no ve el menú de admin. */
export function NavRol() {
  const { sesion, salir } = useAuth();
  const enlace = 'inline-flex h-11 items-center px-2 text-sm font-medium';

  return (
    <header className="border-b border-black/10 dark:border-white/15">
      <nav
        aria-label="Principal"
        className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-2 px-2"
      >
        <Link href="/" className="inline-flex h-11 items-center px-2 font-semibold">
          Mercado
        </Link>
        <div className="flex flex-wrap items-center">
          {sesion.estado === 'autenticado' && (
            <>
              {sesion.usuario.role === Rol.ADMIN && (
                <>
                  <Link href="/admin/puestos" className={enlace}>
                    Puestos
                  </Link>
                  <Link href="/admin/sectores" className={enlace}>
                    Sectores
                  </Link>
                  <Link href="/admin/categorias" className={enlace}>
                    Categorías
                  </Link>
                  <Link href="/admin/usuarios" className={enlace}>
                    Usuarios
                  </Link>
                </>
              )}
              {sesion.usuario.role === Rol.COMERCIANTE && (
                <Link href="/mi-puesto" className={enlace}>
                  Mi puesto
                </Link>
              )}
              <Link href="/perfil" className={enlace}>
                Mi perfil
              </Link>
              <button type="button" onClick={() => void salir()} className={enlace}>
                Salir
              </button>
            </>
          )}
          {sesion.estado === 'anonimo' && (
            <>
              <Link href="/ingresar" className={enlace}>
                Ingresar
              </Link>
              <Link href="/registro" className={enlace}>
                Crear cuenta
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
