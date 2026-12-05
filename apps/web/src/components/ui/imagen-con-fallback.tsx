'use client';

import { useState } from 'react';

/** Imagen que, si falla o no existe, muestra un recuadro neutro con la inicial (nunca un icono roto). */
export function ImagenConFallback({
  src,
  alt,
  className = '',
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  const [fallo, setFallo] = useState(false);
  if (!src || fallo) {
    return (
      <div
        role={alt === '' ? undefined : 'img'}
        aria-label={alt === '' ? undefined : alt}
        aria-hidden={alt === '' ? true : undefined}
        className={`flex items-center justify-center bg-primario-claro text-2xl font-extrabold text-primario ${className}`}
      >
        {alt.trim().charAt(0).toUpperCase() || '·'}
      </div>
    );
  }
  // Las URLs vienen de Supabase Storage y de /public, sin optimizador de Next: <img> es lo adecuado.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFallo(true)}
      className={`object-cover ${className}`}
    />
  );
}
