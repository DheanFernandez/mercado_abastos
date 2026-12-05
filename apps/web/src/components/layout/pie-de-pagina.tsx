import Link from 'next/link';
import { LogoMarca } from '@/components/marca/logo-marca';

/** Pie común: logo, enlaces, "Hecho en Ayacucho" y créditos de fotos. */
export function PieDePagina() {
  return (
    <footer className="mt-auto border-t border-borde bg-superficie">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-secundario sm:flex-row sm:items-center sm:justify-between">
        <Link href="/" aria-label="AyacuchoMarket, inicio" className="inline-flex">
          <LogoMarca tono="claro" />
        </Link>
        <nav aria-label="Pie" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/" className="hover:text-texto">
            Inicio
          </Link>
          <Link href="/catalogo" className="hover:text-texto">
            Catálogo
          </Link>
          <Link href="/carrito" className="hover:text-texto">
            Carrito
          </Link>
          <Link href="/creditos" className="hover:text-texto">
            Créditos de fotos
          </Link>
        </nav>
        <p>Hecho en Ayacucho</p>
      </div>
    </footer>
  );
}
