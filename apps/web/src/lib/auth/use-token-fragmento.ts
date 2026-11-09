'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Lee el token del fragmento (`#t=...`) del enlace del correo y lo borra de la URL, para que no quede en
 * el historial ni viaje a ningún servidor. `undefined` = aún no leído; `null` = el enlace no trae token.
 *
 * El token se lee UNA sola vez y se guarda en un ref: en desarrollo React (Strict Mode) ejecuta el efecto
 * dos veces y la segunda lectura ya no encontraría el fragmento, porque la primera lo borró.
 */
export function useTokenFragmento(): string | null | undefined {
  const leido = useRef<string | null | undefined>(undefined);
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (leido.current === undefined) {
      const valor = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t');
      leido.current = valor;
      if (valor) window.history.replaceState(null, '', window.location.pathname);
    }
    // Lectura única del fragmento al montar (no hay otra forma de leerlo en el cliente).
    setToken(leido.current);
  }, []);

  return token;
}
