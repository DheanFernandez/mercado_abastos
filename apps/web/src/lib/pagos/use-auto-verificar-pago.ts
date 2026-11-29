'use client';

import { type EstadoPago, pedidosAAutoVerificar } from '@mercado/shared';
import { useEffect, useRef } from 'react';
import { verificarPago } from './api';

/** Pedidos ya verificados en esta pestaña: una sola vez por pedido y sesión (límite de verificaciones por usuario). */
const verificados = new Set<string>();

/**
 * Auto-recuperación (fix 008): si el aviso de Mercado Pago no llegó, un pedido pendiente o rechazado se verifica
 * una vez al cargar la pantalla. Si el pago ya estaba aprobado, `alCambiar` recarga los datos. Los fallos
 * (límite, proveedor caído) se ignoran: el cliente conserva "Pagar" y la pantalla de resultado.
 */
export function useAutoVerificarPago(
  pedidos: ReadonlyArray<{ id: string; paymentStatus: EstadoPago }>,
  alCambiar: () => void,
): void {
  const alCambiarRef = useRef(alCambiar);
  useEffect(() => {
    alCambiarRef.current = alCambiar;
  });
  const clave = pedidos.map((p) => `${p.id}:${p.paymentStatus}`).join('|');

  useEffect(() => {
    const ids = pedidosAAutoVerificar(pedidos, verificados);
    for (const id of ids) verificados.add(id);
    if (ids.length === 0) return;
    let vigente = true;
    void Promise.allSettled(ids.map((id) => verificarPago(id))).then((resultados) => {
      // Solo recarga si el estado cambió respecto de lo que se veía (evita bucles).
      const huboCambio = resultados.some(
        (r, i) =>
          r.status === 'fulfilled' &&
          r.value.estadoPago !== pedidos.find((p) => p.id === ids[i])?.paymentStatus,
      );
      if (vigente && huboCambio) alCambiarRef.current();
    });
    return () => {
      vigente = false;
    };
    // `clave` resume `pedidos`: solo se reevalúa cuando cambian ids o estados.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
}
