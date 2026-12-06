import Link from 'next/link';
import { LogoMarca } from '@/components/marca/logo-marca';

/** Pie común: logo, enlaces, "Hecho en Ayacucho" y créditos de fotos. */
export function PieDePagina() {
  return (
    <footer className="mt-auto bg-navy">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-white/80 sm:flex-row sm:items-center sm:justify-between">
        <Link href="/" aria-label="AyacuchoMarket, inicio" className="inline-flex">
          <LogoMarca />
        </Link>
        <nav aria-label="Pie" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/" className="hover:text-white">
            Inicio
          </Link>
          <Link href="/catalogo" className="hover:text-white">
            Catálogo
          </Link>
          <Link href="/carrito" className="hover:text-white">
            Carrito
          </Link>
          <Link href="/creditos" className="hover:text-white">
            Créditos de fotos
          </Link>
        </nav>
        <p>Hecho en Ayacucho</p>
      </div>
    </footer>
  );
}
