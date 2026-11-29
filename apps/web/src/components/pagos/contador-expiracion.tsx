'use client';

import { useEffect, useRef, useState } from 'react';

/** `mm:ss` de un tiempo en milisegundos (nunca negativo). */
export function formatoCuentaRegresiva(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutos = Math.floor(total / 60);
  const segundos = total % 60;
  return `${String(minutos).padStart(2, '0')}:${String(segundos).padStart(2, '0')}`;
}

/**
 * Cuenta regresiva hasta `expiraEn` (hora límite de pago). Al llegar a cero avisa una sola vez con `alVencer`,
 * para que la pantalla vuelva a consultar a la API (que expira el pedido y devuelve el stock).
 */
export function ContadorExpiracion({
  expiraEn,
  alVencer,
}: {
  expiraEn: string;
  alVencer?: () => void;
}) {
  // Empieza en `null` para no pintar un valor distinto en el servidor y en el navegador (hidratación).
  const [ahora, setAhora] = useState<number | null>(null);
  const avisado = useRef(false);
  const alVencerRef = useRef(alVencer);
  useEffect(() => {
    alVencerRef.current = alVencer;
  });

  useEffect(() => {
    avisado.current = false;
    const tic = () => setAhora(Date.now());
    tic();
    const id = setInterval(tic, 1000);
    return () => clearInterval(id);
  }, [expiraEn]);

  const restante = ahora === null ? null : new Date(expiraEn).getTime() - ahora;
  useEffect(() => {
    if (restante !== null && restante <= 0 && !avisado.current) {
      avisado.current = true;
      alVencerRef.current?.();
    }
  }, [restante]);

  if (restante === null) return null;
  if (restante <= 0) {
    return (
      <p role="status" className="text-sm font-medium text-red-800 dark:text-red-300">
        El tiempo para pagar terminó.
      </p>
    );
  }
  return (
    <p className="text-sm" data-testid="contador-expiracion">
      Tienes{' '}
      <time className="font-semibold tabular-nums" dateTime={expiraEn}>
        {formatoCuentaRegresiva(restante)}
      </time>{' '}
      para pagar este pedido.
    </p>
  );
}
