'use client';

import { ORDEN_PRODUCTOS_DEFECTO, ORDENES_PRODUCTOS, type OrdenProductos } from '@mercado/shared';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback } from 'react';

export interface FiltrosCatalogo {
  q: string;
  /** Slug de la categoría ('' = todas). */
  categoria: string;
  orden: OrdenProductos;
}

/**
 * Filtros del catálogo sincronizados con la URL (`q`, `categoria`, `orden`): recargar o compartir el enlace conserva
 * la vista. Cambiar un filtro reemplaza la URL, lo que reinicia el cursor del listado (la clave cambia).
 */
export function useCatalogo() {
  const parametros = useSearchParams();
  const router = useRouter();
  const ruta = usePathname();
  const ordenUrl = parametros.get('orden');
  const filtros: FiltrosCatalogo = {
    q: parametros.get('q') ?? '',
    categoria: parametros.get('categoria') ?? '',
    orden: (ORDENES_PRODUCTOS as readonly string[]).includes(ordenUrl ?? '')
      ? (ordenUrl as OrdenProductos)
      : ORDEN_PRODUCTOS_DEFECTO,
  };
  const cambiar = useCallback(
    (parcial: Partial<FiltrosCatalogo>) => {
      const nuevo = { ...filtros, ...parcial };
      const params = new URLSearchParams();
      if (nuevo.q) params.set('q', nuevo.q);
      if (nuevo.categoria) params.set('categoria', nuevo.categoria);
      if (nuevo.orden !== ORDEN_PRODUCTOS_DEFECTO) params.set('orden', nuevo.orden);
      const texto = params.toString();
      router.replace(texto ? `${ruta}?${texto}` : ruta);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `filtros` se deriva de `parametros`
    [parametros, router, ruta],
  );
  return { filtros, cambiar };
}
