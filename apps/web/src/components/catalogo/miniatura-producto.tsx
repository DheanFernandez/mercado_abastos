'use client';

import { useState } from 'react';

const TAMANOS = { chica: 'size-16', grande: 'w-full aspect-square' } as const;

/**
 * Imagen de un producto o de una tienda. Sin imagen —o si no carga— muestra un marcador genérico
 * (FR-009, spec 002 "Imagen"). Las imágenes vienen de Storage (otro origen), por eso `<img>` y no
 * `next/image`.
 */
export function MiniaturaProducto({
  url,
  alt,
  tamano = 'chica',
}: {
  url: string | null;
  alt: string;
  tamano?: keyof typeof TAMANOS;
}) {
  // Se recuerda la URL que falló: si cambia la imagen, se vuelve a intentar.
  const [fallida, setFallida] = useState<string | null>(null);
  const clases = `${TAMANOS[tamano]} shrink-0 overflow-hidden rounded-lg border border-black/10 dark:border-white/15`;

  if (!url || fallida === url) {
    return (
      <div
        role="img"
        aria-label="Sin imagen"
        className={`${clases} flex items-center justify-center bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400`}
      >
        <svg
          viewBox="0 0 24 24"
          className="size-1/2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <circle cx="8.5" cy="9" r="1.5" />
          <path d="m4 18 5-5 4 4 3-3 4 4" />
        </svg>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      loading="lazy"
      onError={() => setFallida(url)}
      className={`${clases} object-cover`}
    />
  );
}
