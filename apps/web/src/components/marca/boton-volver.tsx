'use client';

import { useRouter, usePathname } from 'next/navigation';

interface Regla {
  patron: RegExp;
  /** A dónde va si no hay historial (o siempre, si `fijo`). */
  destino: (m: RegExpMatchArray) => string;
  /** Con `fijo` no se usa el historial: evita volver a Mercado Pago o a un formulario ya enviado. */
  fijo?: boolean;
}

/** Pantallas que no son la principal de su rol: detalle, checkout, resultado de pago y formularios. */
const REGLAS: readonly Regla[] = [
  { patron: /^\/producto\/[^/]+$/, destino: () => '/' },
  { patron: /^\/tienda\/[^/]+$/, destino: () => '/' },
  { patron: /^\/buscar$/, destino: () => '/' },
  { patron: /^\/carrito$/, destino: () => '/' },
  {
    patron: /^\/pedidos\/([^/]+)\/resultado-pago$/,
    destino: (m) => `/pedidos/${m[1]}`,
    fijo: true,
  },
  { patron: /^\/pedidos\/[^/]+$/, destino: () => '/pedidos' },
  { patron: /^\/mi-puesto\/pedidos$/, destino: () => '/mi-puesto' },
  { patron: /^\/mi-puesto\/[^/]+$/, destino: () => '/mi-puesto' },
  { patron: /^\/mi-puesto\/([^/]+)\/productos$/, destino: (m) => `/mi-puesto/${m[1]}` },
  {
    patron: /^\/mi-puesto\/([^/]+)\/productos\/[^/]+$/,
    destino: (m) => `/mi-puesto/${m[1]}/productos`,
  },
  { patron: /^\/entregas\/disponibles$/, destino: () => '/entregas' },
  { patron: /^\/admin\/puestos\/[^/]+$/, destino: () => '/admin/puestos' },
  { patron: /^\/admin\/usuarios\/[^/]+$/, destino: () => '/admin/usuarios' },
  { patron: /^\/(activar|recuperar|restablecer|registro|ingresar)$/, destino: () => '/' },
];

/** "← Volver" arriba a la izquierda en las pantallas secundarias. */
export function BotonVolver() {
  const ruta = usePathname();
  const router = useRouter();
  let regla: Regla | undefined;
  let m: RegExpMatchArray | null = null;
  for (const r of REGLAS) {
    m = ruta.match(r.patron);
    if (m) {
      regla = r;
      break;
    }
  }
  if (!regla || !m) return null;
  const destino = regla.destino(m);
  const fijo = regla.fijo === true;
  const alVolver = () => {
    if (!fijo && window.history.length > 1) router.back();
    else router.push(destino);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-3">
      <button
        type="button"
        onClick={alVolver}
        className="inline-flex h-11 items-center gap-1 rounded-control px-3 text-sm font-semibold text-primario transition-colors hover:bg-primario-suave"
      >
        <span aria-hidden="true">←</span> Volver
      </button>
    </div>
  );
}
