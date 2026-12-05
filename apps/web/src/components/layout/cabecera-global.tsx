'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogoMarca } from '@/components/marca/logo-marca';
import { IconoCarrito } from '@/components/ui/iconos';
import { useAuth } from '@/lib/auth/use-auth';
import { useCarrito } from '@/lib/carrito/use-carrito';
import { DrawerMovil } from './drawer-movil';
import { enlacesDe, veCarrito } from './enlaces';
import { MenuCuenta } from './menu-cuenta';

const PILDORA =
  'inline-flex h-10 items-center gap-1.5 rounded-pildora px-3 sm:px-4 text-sm font-bold transition-colors';

function Pildora({
  href,
  exacto,
  testid,
  children,
}: {
  href: string;
  exacto?: boolean;
  testid?: string;
  children: React.ReactNode;
}) {
  const ruta = usePathname();
  const activo =
    href === '/' || exacto ? ruta === href : ruta === href || ruta.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      data-testid={testid}
      aria-current={activo ? 'page' : undefined}
      className={`${PILDORA} ${activo ? 'bg-primario-claro text-primario-hover' : 'text-secundario hover:bg-superficie hover:text-texto'}`}
    >
      {children}
    </Link>
  );
}

/** Cabecera única y fija de todo el sitio: logo, navegación por rol, carrito con contador y cuenta. */
export function CabeceraGlobal() {
  const { sesion } = useAuth();
  const { carrito } = useCarrito();
  const lineas = carrito.lineas.length;
  const carritoVisible = veCarrito(sesion);

  const enlaceCarrito = carritoVisible && (
    <Pildora href="/carrito" testid="nav-carrito">
      <IconoCarrito width={18} height={18} />
      <span className="sr-only sm:not-sr-only">Carrito</span>
      {lineas > 0 && (
        <span
          data-testid="carrito-contador"
          aria-label={`${lineas} ${lineas === 1 ? 'producto' : 'productos'}`}
          className="inline-flex min-w-5 items-center justify-center rounded-pildora bg-contador px-1.5 text-xs font-extrabold text-white"
        >
          {lineas}
        </span>
      )}
    </Pildora>
  );

  return (
    <header
      data-testid="cabecera"
      className="sticky top-0 z-40 border-b border-borde bg-background/90 backdrop-blur"
    >
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4">
        <Link
          href="/"
          aria-label="AyacuchoMarket, inicio"
          className="inline-flex h-12 items-center"
        >
          <LogoMarca tono="claro" />
        </Link>
        <nav aria-label="Principal" className="ml-4 hidden items-center gap-1 md:flex">
          {enlacesDe(sesion).map((e) => (
            <Pildora key={e.href} href={e.href} exacto={e.exacto} testid={e.testid}>
              {e.texto}
            </Pildora>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          {enlaceCarrito}
          <div className="hidden md:block">
            <MenuCuenta />
          </div>
          <div className="md:hidden">
            <DrawerMovil />
          </div>
        </div>
      </div>
    </header>
  );
}
