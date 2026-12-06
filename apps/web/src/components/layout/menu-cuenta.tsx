'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth/use-auth';
import { IconoUsuario } from '@/components/ui/iconos';

const ITEM =
  'flex h-11 w-full items-center rounded-control px-3 text-left text-sm transition-colors hover:bg-superficie';

/** Cuenta en la cabecera (escritorio): invitado → Ingresar / Crear cuenta; con sesión → desplegable. Escape lo cierra. */
export function MenuCuenta() {
  const { sesion, salir } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false);
    };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierto]);

  if (sesion.estado === 'cargando') return null;
  if (sesion.estado === 'anonimo') {
    return (
      <div className="flex items-center gap-2">
        <Link
          href="/ingresar"
          className="inline-flex h-10 items-center rounded-pildora px-4 text-sm font-bold text-texto transition-colors hover:bg-superficie"
        >
          Ingresar
        </Link>
        <Link
          href="/registro"
          className="inline-flex h-10 items-center rounded-pildora bg-primario px-4 text-sm font-bold text-white transition-colors hover:bg-primario-hover"
        >
          Crear cuenta
        </Link>
      </div>
    );
  }
  return (
    <div ref={raiz} className="relative">
      <button
        type="button"
        data-testid="menu-cuenta"
        aria-haspopup="menu"
        aria-expanded={abierto}
        onClick={() => setAbierto((a) => !a)}
        className="inline-flex h-10 items-center gap-2 rounded-pildora border border-borde px-3 text-sm font-bold transition-colors hover:bg-superficie"
      >
        <IconoUsuario width={18} height={18} />
        <span className="max-w-32 truncate">{sesion.usuario.name.split(' ')[0]}</span>
      </button>
      {abierto && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-48 rounded-tarjeta border border-borde bg-background p-1 shadow-lg"
        >
          <Link role="menuitem" href="/perfil" className={ITEM} onClick={() => setAbierto(false)}>
            Mi perfil
          </Link>
          <button
            type="button"
            role="menuitem"
            className={ITEM}
            onClick={() => {
              setAbierto(false);
              void salir();
            }}
          >
            Salir
          </button>
        </div>
      )}
    </div>
  );
}
