import type { ReactNode, SVGProps } from 'react';

type Props = SVGProps<SVGSVGElement>;

function Lienzo({ children, ...props }: Props) {
  return (
    <svg
      viewBox="0 0 48 48"
      width="40%"
      height="40%"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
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

const ICONOS: Record<string, ReactNode> = {
  frutas: (
    <>
      <path d="M24 14c-6-5-16-2-16 10 0 9 7 16 11 16 3 0 3-1 5-1s2 1 5 1c4 0 11-7 11-16 0-12-10-15-16-10z" />
      <path d="M24 14c0-4 2-7 6-8" />
    </>
  ),
  verduras: (
    <>
      <path d="M12 36 34 14c3 6 2 12-3 17-5 5-12 6-19 5z" />
      <path d="M34 14c2-3 5-4 8-4M34 14c0-3 1-6 4-8" />
    </>
  ),
  tuberculos: (
    <>
      <path d="M10 28c0-9 8-15 18-14 8 1 11 8 9 15-2 7-9 10-17 9-6-1-10-4-10-10z" />
      <path d="M20 22h.01M29 26h.01M24 32h.01" />
    </>
  ),
  abarrotes: (
    <>
      <path d="M12 16h24l-2 24H14z" />
      <path d="M18 16c0-6 12-6 12 0M12 24h24" />
    </>
  ),
  carnes: (
    <>
      <path d="M8 26c0-10 10-16 20-14 8 2 12 9 10 16-2 6-9 8-17 7-7-1-13-3-13-9z" />
      <circle cx="29" cy="22" r="4" />
    </>
  ),
  lacteos: (
    <>
      <path d="M18 6h12v7l5 8v19H13V21l5-8z" />
      <path d="M13 26h22" />
    </>
  ),
  menestras: (
    <>
      <path d="M10 30c0-9 6-16 14-16s14 7 14 16c-6 6-22 6-28 0z" />
      <path d="M18 26h.01M24 29h.01M30 26h.01" />
    </>
  ),
  pescados: (
    <>
      <path d="M6 24c6-9 18-12 28-4l8-6v20l-8-6c-10 8-22 5-28-4z" />
      <path d="M16 22h.01" />
    </>
  ),
};

/** Icono propio de una categoría (por slug), o `null` si no hay: el llamador usa entonces la inicial. */
export function IconoCategoria({ slug, ...props }: { slug: string } & Props) {
  const icono = ICONOS[slug];
  return icono ? <Lienzo {...props}>{icono}</Lienzo> : null;
}

export const tieneIconoCategoria = (slug: string) => slug in ICONOS;
