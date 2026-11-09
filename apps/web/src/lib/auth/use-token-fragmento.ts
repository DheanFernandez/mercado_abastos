'use client';

import { useEffect, useState } from 'react';

/**
 * Lee el token del fragmento (`#t=...`) del enlace del correo y lo borra de la URL, para que no quede en
 * el historial ni viaje a ningún servidor. `undefined` = aún no leído; `null` = el enlace no trae token.
 */
export function useTokenFragmento(): string | null | undefined {
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const valor = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t');
    if (valor) window.history.replaceState(null, '', window.location.pathname);
    // Lectura única del fragmento al montar (no hay otra forma de leerlo en el cliente).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(valor);
  }, []);

  return token;
}
