'use client';

import type { Cotizacion, CotizarInput, ProductoSinStock } from '@mercado/shared';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, mensajeDeError } from '@/lib/errores';
import { cotizar } from '@/lib/pedidos/api';

/** Espera tras el último cambio de cantidad antes de pedir la cotización (evita una llamada por clic). */
export const ESPERA_COTIZACION_MS = 300;

export type EstadoCotizacion = 'inactivo' | 'calculando' | 'ok' | 'error';

export interface UsoCotizacion {
  estado: EstadoCotizacion;
  /** Los importes que devolvió el servidor para el carrito actual; `null` mientras se calcula o si falló. */
  cotizacion: Cotizacion | null;
  /** Mensaje para el usuario cuando falló la cotización. */
  mensajeError: string | null;
  /** Código de la API (`PRODUCTO_NO_DISPONIBLE`, `STOCK_INSUFICIENTE`, `RED`…) cuando falló. */
  codigoError: string | null;
  /** Productos que el servidor señaló en un 409 (con su stock disponible). */
  productosAfectados: ProductoSinStock[];
  reintentar: () => void;
}

interface Resultado {
  clave: string;
  intento: number;
  cotizacion: Cotizacion | null;
  error: ApiError | Error | null;
}

/**
 * Cotización del carrito con `POST /orders/cotizar` (FR-025, T060). Los importes salen del servidor: la pantalla
 * los muestra tal cual y no suma nada. Con cada cambio de los ítems espera `ESPERA_COTIZACION_MS`, y una respuesta
 * vieja nunca pisa a una más nueva (la clave de lo pedido viaja con el resultado). Mientras la respuesta no
 * corresponde a los ítems actuales el estado es `calculando`, y quien la usa debe bloquear "Continuar".
 * `habilitado` es falso sin sesión de cliente: ahí no se cotiza (el endpoint es solo de clientes).
 */
export function useCotizacion(items: CotizarInput['items'], habilitado: boolean): UsoCotizacion {
  const clave = JSON.stringify(items);
  const [intento, setIntento] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const activo = habilitado && items.length > 0;

  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    const temporizador = setTimeout(() => {
      cotizar(JSON.parse(clave) as CotizarInput['items']).then(
        (cotizacion) => {
          if (vigente) setResultado({ clave, intento, cotizacion, error: null });
        },
        (error: unknown) => {
          if (vigente) {
            setResultado({
              clave,
              intento,
              cotizacion: null,
              error: error instanceof Error ? error : new Error(String(error)),
            });
          }
        },
      );
    }, ESPERA_COTIZACION_MS);
    return () => {
      vigente = false;
      clearTimeout(temporizador);
    };
  }, [activo, clave, intento]);

  const reintentar = useCallback(() => setIntento((n) => n + 1), []);

  if (!activo) {
    return {
      estado: 'inactivo',
      cotizacion: null,
      mensajeError: null,
      codigoError: null,
      productosAfectados: [],
      reintentar,
    };
  }
  const actual = resultado && resultado.clave === clave && resultado.intento === intento;
  if (!actual) {
    return {
      estado: 'calculando',
      cotizacion: null,
      mensajeError: null,
      codigoError: null,
      productosAfectados: [],
      reintentar,
    };
  }
  if (resultado.error) {
    const e = resultado.error;
    const api = e instanceof ApiError ? e : null;
    return {
      estado: 'error',
      cotizacion: null,
      mensajeError: mensajeDeError(e),
      codigoError: api?.codigo ?? null,
      productosAfectados:
        api && Array.isArray(api.detalles.productos)
          ? (api.detalles.productos as ProductoSinStock[])
          : [],
      reintentar,
    };
  }
  return {
    estado: 'ok',
    cotizacion: resultado.cotizacion,
    mensajeError: null,
    codigoError: null,
    productosAfectados: [],
    reintentar,
  };
}
