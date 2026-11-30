'use client';

import { Rol } from '@mercado/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useAuth } from '@/lib/auth/use-auth';
import { useCarrito } from '@/lib/carrito/use-carrito';

/** Logo de texto: "Mercado" en negro y "DHEAN" en el azul principal. */
export function Logo() {
  return (
    <Link
      href="/"
      aria-label="MercadoDHEAN, inicio"
      className="inline-flex h-11 items-center gap-2"
    >
      <span
        aria-hidden="true"
        className="inline-flex size-8 items-center justify-center rounded-control bg-marca"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="#fff" strokeWidth="2.6">
          <path d="M6 18V8l6 6.5L18 8v10" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="text-lg font-semibold tracking-tight text-texto">
        Mercado<span className="text-primario">DHEAN</span>
      </span>
    </Link>
  );
}

function Enlace({ href, children }: { href: string; children: ReactNode }) {
  const ruta = usePathname();
  const activo = href === '/' ? ruta === '/' : ruta === href || ruta.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={activo ? 'page' : undefined}
      className={`inline-flex h-10 items-center rounded-control px-3 text-sm transition-colors ${
        activo
          ? 'bg-primario-suave font-semibold text-primario-hover'
          : 'text-secundario hover:bg-superficie hover:text-texto'
      }`}
    >
      {children}
    </Link>
  );
}

/** Navegación superior según el rol (FR-033): el cliente no ve el menú de admin. */
export function NavRol() {
  const { sesion, salir } = useAuth();
  const { carrito } = useCarrito();
  const lineas = carrito.lineas.length;
  const esComprador =
    sesion.estado === 'anonimo' ||
    (sesion.estado === 'autenticado' && sesion.usuario.role === Rol.CLIENTE);

  return (
    <header className="border-b border-borde bg-background">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-4 px-4 py-1">
        <Logo />
        <nav aria-label="Principal" className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
          {esComprador && (
            <>
              <Enlace href="/">Tiendas</Enlace>
              <Enlace href="/carrito">Carrito{lineas > 0 && ` (${lineas})`}</Enlace>
            </>
          )}
          {sesion.estado === 'autenticado' && (
            <>
              {sesion.usuario.role === Rol.ADMIN && (
                <>
                  <Enlace href="/admin/puestos">Puestos</Enlace>
                  <Enlace href="/admin/sectores">Sectores</Enlace>
                  <Enlace href="/admin/categorias">Categorías</Enlace>
                  <Enlace href="/admin/usuarios">Usuarios</Enlace>
                  <Enlace href="/admin/pedidos">Pedidos</Enlace>
                  <Enlace href="/admin/reembolsos">Reembolsos</Enlace>
                  <Enlace href="/admin/resumen">Resumen</Enlace>
                </>
              )}
              {sesion.usuario.role === Rol.COMERCIANTE && (
                <>
                  <Enlace href="/mi-puesto">Mi puesto</Enlace>
                  <Enlace href="/mi-puesto/pedidos">Pedidos</Enlace>
                </>
              )}
              {sesion.usuario.role === Rol.REPARTIDOR && (
                <>
                  <Enlace href="/entregas/disponibles">Disponibles</Enlace>
                  <Enlace href="/entregas">Mis entregas</Enlace>
                </>
              )}
              {sesion.usuario.role === Rol.CLIENTE && <Enlace href="/pedidos">Mis pedidos</Enlace>}
              <Enlace href="/perfil">Mi perfil</Enlace>
              <button
                type="button"
                onClick={() => void salir()}
                className="inline-flex h-10 items-center rounded-control px-3 text-sm text-secundario transition-colors hover:bg-superficie hover:text-texto"
              >
                Salir
              </button>
            </>
          )}
          {sesion.estado === 'anonimo' && (
            <>
              <Enlace href="/ingresar">Ingresar</Enlace>
              <Enlace href="/registro">Crear cuenta</Enlace>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
