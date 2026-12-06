'use client';

import { useState, type ReactNode } from 'react';

/**
 * Imagen que, si falla o no existe, muestra un recuadro de color (`fondo`, por defecto primario claro) con `icono` o,
 * si no hay, `inicial` (nunca un icono roto). `fondo` también va detrás de la foto. Con `alt=""` es decorativa.
 */
export function ImagenConFallback({
  src,
  alt,
  className = '',
  fondo = 'var(--color-primario-claro)',
  icono,
  inicial,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fondo?: string;
  icono?: ReactNode;
  /** Texto de respaldo cuando no hay icono (p. ej. la inicial del nombre del producto). */
  inicial?: string;
}) {
  const [fallo, setFallo] = useState(false);
  const decorativa = alt === '';
  if (!src || fallo) {
    return (
      <div
        role={decorativa ? undefined : 'img'}
        aria-label={decorativa ? undefined : alt}
        aria-hidden={decorativa ? true : undefined}
        style={{ background: fondo }}
        className={`flex items-center justify-center overflow-hidden text-navy/60 ${className}`}
      >
        {icono ?? (
          <span className="text-3xl font-extrabold">
            {(inicial ?? '').trim().charAt(0).toUpperCase() || '·'}
          </span>
        )}
      </div>
    );
  }
  return (
    <div style={{ background: fondo }} className={`overflow-hidden ${className}`}>
      {/* Las URLs vienen de Supabase Storage y de /public, sin optimizador de Next: <img> es lo adecuado. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFallo(true)}
        className="size-full object-cover"
      />
    </div>
  );
}
