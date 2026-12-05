'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { IconoPuesto } from '@/components/ui/iconos';

const IMAGENES = ['/images/hero/hero-1.jpg', '/images/hero/hero-2.jpg', '/images/hero/hero-3.jpg'];
const INTERVALO_MS = 6000;

/**
 * Carrusel del hero: 3 fotos con degradado oscuro y, encima, el contenido que se le pase (título, subtítulo y
 * buscador). Autoplay de 6 s que se apaga con `prefers-reduced-motion`, al enfocar o con el botón Pausa.
 * Una foto que no carga se reemplaza por un fondo navy con icono.
 */
export function HeroCarrusel({ children }: { children: ReactNode }) {
  const [actual, setActual] = useState(0);
  const [pausado, setPausado] = useState(false);
  const [enfocado, setEnfocado] = useState(false);
  const [reducido, setReducido] = useState(false);
  const [fallidas, setFallidas] = useState<readonly number[]>([]);
  const raiz = useRef<HTMLElement>(null);

  useEffect(() => {
    const consulta = window.matchMedia('(prefers-reduced-motion: reduce)');
    const leer = () => setReducido(consulta.matches);
    leer();
    consulta.addEventListener('change', leer);
    return () => consulta.removeEventListener('change', leer);
  }, []);

  const reproduciendo = !pausado && !enfocado && !reducido;
  useEffect(() => {
    if (!reproduciendo) return;
    const id = window.setInterval(() => setActual((i) => (i + 1) % IMAGENES.length), INTERVALO_MS);
    return () => window.clearInterval(id);
  }, [reproduciendo, actual]);

  const ir = useCallback((i: number) => setActual((i + IMAGENES.length) % IMAGENES.length), []);
  const control =
    'inline-flex size-10 items-center justify-center rounded-pildora bg-background/85 text-texto shadow-sm transition-colors hover:bg-background';

  return (
    <section
      ref={raiz}
      aria-roledescription="carrusel"
      aria-label="Destacados del mercado"
      data-testid="hero-carrusel"
      onFocus={() => setEnfocado(true)}
      onBlur={(e) => {
        if (!raiz.current?.contains(e.relatedTarget as Node | null)) setEnfocado(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') ir(actual - 1);
        if (e.key === 'ArrowRight') ir(actual + 1);
      }}
      className="relative isolate flex min-h-80 flex-col justify-end overflow-hidden rounded-panel bg-navy sm:min-h-96"
    >
      <div aria-live={reproduciendo ? 'off' : 'polite'} className="absolute inset-0 -z-10">
        {IMAGENES.map((src, i) => (
          <div
            key={src}
            role="group"
            aria-roledescription="diapositiva"
            aria-label={`${i + 1} de ${IMAGENES.length}`}
            aria-hidden={i !== actual}
            className={`absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none ${
              i === actual ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {fallidas.includes(i) ? (
              <div className="flex size-full items-center justify-center bg-navy text-white/40">
                <IconoPuesto width={64} height={64} />
              </div>
            ) : (
              <Image
                src={src}
                alt=""
                fill
                priority={i === 0}
                sizes="(min-width: 1152px) 1152px, 100vw"
                className="object-cover"
                onError={() => setFallidas((f) => (f.includes(i) ? f : [...f, i]))}
              />
            )}
          </div>
        ))}
        <div className="absolute inset-0 bg-gradient-to-t from-navy/85 via-navy/45 to-navy/15" />
      </div>

      <div className="flex flex-col gap-4 p-5 text-white sm:p-8">{children}</div>

      <div className="flex items-center justify-between gap-3 px-5 pb-4 sm:px-8">
        <div role="tablist" aria-label="Elegir diapositiva" className="flex items-center gap-2">
          {IMAGENES.map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === actual}
              aria-label={`Ir a la diapositiva ${i + 1}`}
              onClick={() => ir(i)}
              className={`h-2.5 rounded-pildora transition-all ${
                i === actual ? 'w-6 bg-ambar' : 'w-2.5 bg-white/50 hover:bg-white/80'
              }`}
            />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Diapositiva anterior"
            onClick={() => ir(actual - 1)}
            className={control}
          >
            ‹
          </button>
          <button
            type="button"
            aria-pressed={pausado}
            aria-label={pausado ? 'Reanudar carrusel' : 'Pausar carrusel'}
            onClick={() => setPausado((p) => !p)}
            className={control}
          >
            {pausado ? '▶' : '❚❚'}
          </button>
          <button
            type="button"
            aria-label="Diapositiva siguiente"
            onClick={() => ir(actual + 1)}
            className={control}
          >
            ›
          </button>
        </div>
      </div>
    </section>
  );
}
