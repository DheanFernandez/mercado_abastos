'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { IconoCerrar } from '@/components/ui/iconos';
import { useAuth } from '@/lib/auth/use-auth';
import { enlacesDe } from './enlaces';

/** Menú de ≤ 768 px: panel a pantalla con foco atrapado (<dialog>), Escape y cierre al navegar. */
export function DrawerMovil() {
  const { sesion, salir } = useAuth();
  const ruta = usePathname();
  // Abierto solo en la ruta donde se abrió: al navegar se cierra sin sincronizar estado en un efecto.
  const [abiertoEn, setAbiertoEn] = useState<string | null>(null);
  const abierto = abiertoEn === ruta;
  const setAbierto = (valor: boolean) => setAbiertoEn(valor ? ruta : null);
  const dialogo = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (abierto && !d.open) d.showModal();
    if (!abierto && d.open) d.close();
  }, [abierto]);

  const enlaces = enlacesDe(sesion);
  const item =
    'flex h-12 items-center rounded-control px-3 text-base font-bold transition-colors hover:bg-superficie';
  return (
    <>
      <button
        type="button"
        data-testid="menu-movil"
        aria-label="Abrir menú"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        onClick={() => setAbierto(true)}
        className="inline-flex size-11 items-center justify-center rounded-control hover:bg-superficie"
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      <dialog
        ref={dialogo}
        aria-label="Menú"
        onCancel={(e) => {
          e.preventDefault();
          setAbierto(false);
        }}
        onClick={(e) => {
          if (e.target === dialogo.current) setAbierto(false);
        }}
        className="m-0 ml-auto h-full max-h-full w-72 max-w-[85vw] bg-background p-3 shadow-lg backdrop:bg-navy/50"
      >
        <div className="flex items-center justify-between pb-2">
          <span className="px-3 font-extrabold">Menú</span>
          <button
            type="button"
            aria-label="Cerrar menú"
            onClick={() => setAbierto(false)}
            className="inline-flex size-11 items-center justify-center rounded-control hover:bg-superficie"
          >
            <IconoCerrar />
          </button>
        </div>
        <nav aria-label="Menú móvil" className="flex flex-col gap-1">
          {enlaces.map((e) => (
            <Link key={e.href} href={e.href} className={item}>
              {e.texto}
            </Link>
          ))}
          <hr className="my-2 border-borde" />
          {sesion.estado === 'anonimo' && (
            <>
              <Link href="/ingresar" className={item}>
                Ingresar
              </Link>
              <Link href="/registro" className={item}>
                Crear cuenta
              </Link>
            </>
          )}
          {sesion.estado === 'autenticado' && (
            <>
              <Link href="/perfil" className={item}>
                Mi perfil
              </Link>
              <button
                type="button"
                className={`${item} w-full text-left`}
                onClick={() => {
                  setAbierto(false);
                  void salir();
                }}
              >
                Salir
              </button>
            </>
          )}
        </nav>
      </dialog>
    </>
  );
}
