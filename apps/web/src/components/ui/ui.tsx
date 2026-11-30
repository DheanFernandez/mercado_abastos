import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variante = 'primario' | 'secundario' | 'peligro';

const ESTILOS: Record<Variante, string> = {
  primario: 'bg-primario text-white hover:bg-primario-hover active:bg-primario-hover',
  secundario: 'border border-borde bg-background hover:bg-superficie active:bg-superficie',
  peligro: 'bg-error text-white hover:opacity-90',
};

const BASE =
  'inline-flex h-11 items-center justify-center rounded-control px-4 font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50';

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
    error: 'border-error-borde bg-error-fondo text-error',
    ok: 'border-exito-borde bg-exito-fondo text-exito',
    info: 'border-borde bg-superficie text-texto',
  }[tipo];
  return (
    <div
      role={tipo === 'error' ? 'alert' : 'status'}
      className={`rounded-control border px-3 py-2 text-sm ${colores}`}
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
  ancho?: 'max-w-md' | 'max-w-3xl' | 'max-w-5xl';
  children: ReactNode;
}) {
  return (
    <main className={`mx-auto flex w-full ${ancho} flex-1 flex-col gap-6 px-4 py-8`}>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight">{titulo}</h1>
        {descripcion && <p className="text-secundario">{descripcion}</p>}
      </header>
      {children}
    </main>
  );
}

const ACENTO_TARJETA = {
  verde: 'border-t-verde shadow-tarjeta-verde',
  naranja: 'border-t-naranja shadow-tarjeta-naranja',
  azul: 'border-t-marca shadow-tarjeta',
} as const;

/** Tarjeta con filete superior fino de color (verde por defecto) y sombra con tinte. */
export function Tarjeta({
  children,
  acento = 'azul',
}: {
  children: ReactNode;
  acento?: keyof typeof ACENTO_TARJETA;
}) {
  return (
    <section
      className={`flex flex-col gap-4 rounded-tarjeta border border-borde border-t-[3px] bg-background p-4 ${ACENTO_TARJETA[acento]}`}
    >
      {children}
    </section>
  );
}

/** Estado de carga: esqueletos grises (el texto queda solo para lectores de pantalla). */
export function Cargando({ texto = 'Cargando…', filas = 3 }: { texto?: string; filas?: number }) {
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">{texto}</span>
      {Array.from({ length: filas }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="flex items-center gap-3 rounded-tarjeta border border-borde p-3"
        >
          <div className="esqueleto size-16 shrink-0" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="esqueleto h-4 w-2/3" />
            <div className="esqueleto h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Carga de una pantalla completa (antes de saber qué mostrar). */
export function CargandoPagina() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <div aria-hidden="true" className="esqueleto h-8 w-1/2" />
      <Cargando />
    </main>
  );
}

/** Estado vacío: un mensaje claro y, si ayuda, la siguiente acción. */
export function EstadoVacio({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-tarjeta border border-dashed border-borde bg-superficie px-4 py-10 text-center">
      <p className="font-semibold">{titulo}</p>
      {children && <div className="text-sm text-secundario">{children}</div>}
    </div>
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
