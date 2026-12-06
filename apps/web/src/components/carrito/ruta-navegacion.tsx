import Link from 'next/link';

/** "Catálogo › Mi carrito": ruta de navegación del carrito (FR-014). */
export function RutaNavegacion() {
  return (
    <nav aria-label="Ruta de navegación" className="text-sm text-secundario">
      <ol className="flex items-center gap-2">
        <li>
          <Link href="/catalogo" className="underline">
            Catálogo
          </Link>
        </li>
        <li aria-hidden="true">›</li>
        <li aria-current="page" className="font-bold text-texto">
          Mi carrito
        </li>
      </ol>
    </nav>
  );
}
