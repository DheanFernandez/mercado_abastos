'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { mensajeDeError } from './errores';

interface Pagina<T> {
  items: T[];
  nextCursor: string | null;
}

interface Estado<T> {
  clave: string;
  items: T[];
  siguiente: string | null;
  error: string | null;
  cargandoMas: boolean;
}

/**
 * Listado con "Cargar más" por cursor. Reinicia al cambiar `clave` (filtro o búsqueda) y descarta las
 * respuestas de cargas anteriores.
 */
export function usePaginado<T>(cargar: (cursor?: string) => Promise<Pagina<T>>, clave: string) {
  const [estado, setEstado] = useState<Estado<T>>({
    clave: '',
    items: [],
    siguiente: null,
    error: null,
    cargandoMas: false,
  });
  const cargarRef = useRef(cargar);
  const claveRef = useRef(clave);
  useEffect(() => {
    cargarRef.current = cargar;
    claveRef.current = clave;
  });

  useEffect(() => {
    let vigente = true;
    cargarRef.current().then(
      (p) =>
        vigente &&
        setEstado({
          clave,
          items: p.items,
          siguiente: p.nextCursor,
          error: null,
          cargandoMas: false,
        }),
      (fallo: unknown) =>
        vigente &&
        setEstado({
          clave,
          items: [],
          siguiente: null,
          error: mensajeDeError(fallo),
          cargandoMas: false,
        }),
    );
    return () => {
      vigente = false;
    };
  }, [clave]);

  const actual = estado.clave === clave;
  const cursor = actual ? estado.siguiente : null;
  const cargarMas = useCallback(() => {
    if (!cursor) return;
    const claveAlPedir = claveRef.current;
    setEstado((e) => ({ ...e, cargandoMas: true, error: null }));
    cargarRef.current(cursor).then(
      (p) =>
        setEstado((e) =>
          e.clave === claveAlPedir
            ? { ...e, items: [...e.items, ...p.items], siguiente: p.nextCursor, cargandoMas: false }
            : e,
        ),
      (fallo: unknown) =>
        setEstado((e) =>
          e.clave === claveAlPedir ? { ...e, error: mensajeDeError(fallo), cargandoMas: false } : e,
        ),
    );
  }, [cursor]);

  const reemplazar = useCallback(
    (cambio: (items: T[]) => T[]) => setEstado((e) => ({ ...e, items: cambio(e.items) })),
    [],
  );

  return {
    items: actual ? estado.items : [],
    error: actual ? estado.error : null,
    cargando: !actual,
    cargandoMas: actual && estado.cargandoMas,
    hayMas: cursor !== null,
    cargarMas,
    reemplazar,
  };
}
