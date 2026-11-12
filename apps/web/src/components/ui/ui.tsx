import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variante = 'primario' | 'secundario' | 'peligro';

const ESTILOS: Record<Variante, string> = {
  primario: 'bg-foreground text-background',
  secundario: 'border border-black/20 dark:border-white/25',
  peligro: 'bg-red-700 text-white',
};

const BASE =
  'inline-flex h-11 items-center justify-center rounded-lg px-4 font-medium transition-opacity disabled:opacity-50';

interface BotonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
  /** Muestra el texto de envío y bloquea el botón (evita el doble toque). */
  cargando?: boolean;
  textoCargando?: string;
}

export function Boton({
  variante = 'primario',
  cargando = false,
  textoCargando = 'Enviando…',
  children,
  className = '',
  disabled,
  type = 'button',
  ...props
}: BotonProps) {
  return (
    <button
      type={type}
      disabled={disabled || cargando}
      className={`${BASE} ${ESTILOS[variante]} ${className}`}
      {...props}
    >
      {cargando ? textoCargando : children}
    </button>
  );
}

export function EnlaceBoton({
  href,
  variante = 'secundario',
  children,
}: {
  href: string;
  variante?: Variante;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={`${BASE} ${ESTILOS[variante]}`}>
      {children}
    </Link>
  );
}

export function Alerta({
  tipo = 'error',
  children,
}: {
  tipo?: 'error' | 'ok' | 'info';
  children: ReactNode;
}) {
  const colores = {
    error: 'border-red-600/40 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300',
    ok: 'border-green-600/40 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300',
    info: 'border-black/15 bg-zinc-50 text-zinc-800 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-200',
  }[tipo];
  return (
    <div
      role={tipo === 'error' ? 'alert' : 'status'}
      className={`rounded-lg border px-3 py-2 text-sm ${colores}`}
    >
      {children}
    </div>
  );
}

/** Contenedor de pantalla: una columna de hasta 28rem, con el margen de 16 px de móvil. */
export function Pantalla({
  titulo,
  descripcion,
  ancho = 'max-w-md',
  children,
}: {
  titulo: string;
  descripcion?: ReactNode;
  ancho?: 'max-w-md' | 'max-w-3xl';
  children: ReactNode;
}) {
  return (
    <main className={`mx-auto flex w-full ${ancho} flex-1 flex-col gap-5 px-4 py-6`}>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold leading-tight">{titulo}</h1>
        {descripcion && <p className="text-zinc-600 dark:text-zinc-400">{descripcion}</p>}
      </header>
      {children}
    </main>
  );
}

export function Tarjeta({ children }: { children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-black/10 p-4 dark:border-white/15">
      {children}
    </section>
  );
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <p role="status" className="px-4 py-10 text-center text-zinc-600 dark:text-zinc-400">
      {texto}
    </p>
  );
}

/** Pantalla 403: el rol no tiene permiso (la API es la que decide; esto solo es ayuda de usabilidad). */
export function Prohibido() {
  return (
    <Pantalla titulo="No tienes permiso" descripcion="Tu cuenta no puede ver esta página.">
      <EnlaceBoton href="/">Ir al inicio</EnlaceBoton>
    </Pantalla>
  );
}
