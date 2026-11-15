'use client';

import {
  agregarAlCarrito,
  cambiarCantidad,
  carritoVacio,
  quitarDelCarrito,
  type Carrito,
  type LineaCarrito,
  type ResultadoCarrito,
} from '@mercado/shared';
import { useCallback, useSyncExternalStore } from 'react';
import {
  carritoDelServidor,
  carritoSoloEnMemoria,
  guardarCarrito,
  obtenerCarrito,
  suscribirCarrito,
} from './almacen';

export interface UsoCarrito {
  carrito: Carrito;
  /** El navegador no deja guardar el carrito: se perdería al recargar. */
  soloMemoria: boolean;
  agregar(linea: LineaCarrito): ResultadoCarrito;
  cambiar(productId: string, cantidadMilesimas: number): ResultadoCarrito;
  quitar(productId: string): void;
  vaciar(): void;
  /** Reemplaza el carrito (p. ej. tras refrescar precios con el servidor). */
  reemplazar(carrito: Carrito): void;
}

/** Carrito de este navegador, compartido entre pantallas y pestañas (`storage`). */
export function useCarrito(): UsoCarrito {
  const carrito = useSyncExternalStore(suscribirCarrito, obtenerCarrito, carritoDelServidor);
  const soloMemoria = useSyncExternalStore(suscribirCarrito, carritoSoloEnMemoria, () => false);

  const agregar = useCallback((linea: LineaCarrito) => {
    const resultado = agregarAlCarrito(obtenerCarrito(), linea);
    if (resultado.ok) guardarCarrito(resultado.carrito);
    return resultado;
  }, []);
  const cambiar = useCallback((productId: string, cantidadMilesimas: number) => {
    const resultado = cambiarCantidad(obtenerCarrito(), productId, cantidadMilesimas);
    if (resultado.ok) guardarCarrito(resultado.carrito);
    return resultado;
  }, []);
  const quitar = useCallback((productId: string) => {
    guardarCarrito(quitarDelCarrito(obtenerCarrito(), productId));
  }, []);
  const vaciar = useCallback(() => guardarCarrito(carritoVacio()), []);
  const reemplazar = useCallback((nuevo: Carrito) => guardarCarrito(nuevo), []);

  return { carrito, soloMemoria, agregar, cambiar, quitar, vaciar, reemplazar };
}
