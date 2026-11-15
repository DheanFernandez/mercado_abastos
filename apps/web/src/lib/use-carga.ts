'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { mensajeDeError } from './errores';

interface Carga<T> {
  datos: T | null;
  error: string | null;
  cargando: boolean;
  recargar: () => void;
}

/** Carga datos al montar y cada vez que cambia `clave`; descarta respuestas de cargas anteriores. */
export function useCarga<T>(cargar: () => Promise<T>, clave: string): Carga<T> {
  const [estado, setEstado] = useState<{ datos: T | null; error: string | null; clave: string }>({
    datos: null,
    error: null,
    clave: '',
  });
  const [version, setVersion] = useState(0);
  const cargarRef = useRef(cargar);
  useEffect(() => {
    cargarRef.current = cargar;
  });

  useEffect(() => {
    let vigente = true;
    cargarRef.current().then(
      (datos) => vigente && setEstado({ datos, error: null, clave }),
      (fallo: unknown) =>
        vigente && setEstado({ datos: null, error: mensajeDeError(fallo), clave }),
    );
    return () => {
      vigente = false;
    };
  }, [clave, version]);

  const recargar = useCallback(() => setVersion((v) => v + 1), []);
  return {
    datos: estado.clave === clave ? estado.datos : null,
    error: estado.clave === clave ? estado.error : null,
    cargando: estado.clave !== clave,
    recargar,
  };
}
