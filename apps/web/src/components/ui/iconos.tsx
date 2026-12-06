import type { SVGProps } from 'react';

// Iconos SVG propios (trazo de 2 px, sin dependencias). Decorativos: aria-hidden; quien los use añade el texto.

type Props = SVGProps<SVGSVGElement>;

function Base({ children, ...props }: Props) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const IconoBuscar = (p: Props) => (
  <Base {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Base>
);
export const IconoCarrito = (p: Props) => (
  <Base {...p}>
    <circle cx="9" cy="20" r="1.5" />
    <circle cx="18" cy="20" r="1.5" />
    <path d="M2 3h3l2.5 12h11l2-8H6" />
  </Base>
);
export const IconoUsuario = (p: Props) => (
  <Base {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
  </Base>
);
export const IconoCerrar = (p: Props) => (
  <Base {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Base>
);
export const IconoMas = (p: Props) => (
  <Base {...p}>
    <path d="M12 5v14M5 12h14" />
  </Base>
);
export const IconoMenos = (p: Props) => (
  <Base {...p}>
    <path d="M5 12h14" />
  </Base>
);
export const IconoCheck = (p: Props) => (
  <Base {...p}>
    <path d="m5 12 5 5 9-10" />
  </Base>
);
export const IconoPuesto = (p: Props) => (
  <Base {...p}>
    <path d="M3 9 5 4h14l2 5" />
    <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
    <path d="M5 12v8h14v-8" />
  </Base>
);
export const IconoImprimir = (p: Props) => (
  <Base {...p}>
    <path d="M7 9V3h10v6M7 17H4v-6h16v6h-3" />
    <path d="M7 14h10v7H7z" />
  </Base>
);
export const IconoPapelera = (p: Props) => (
  <Base {...p}>
    <path d="M4 7h16M10 11v6M14 11v6" />
    <path d="M6 7l1 13h10l1-13M9 7V4h6v3" />
  </Base>
);
