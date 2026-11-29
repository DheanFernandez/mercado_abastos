'use client';

import { useRef, useState } from 'react';
import { Alerta, Boton } from '@/components/ui/ui';
import { ApiError, mensajeDeError } from '@/lib/errores';
import { iniciarPago } from '@/lib/pagos/api';

/** Va a la dirección de pago de Mercado Pago. Aislado para poder cambiarlo sin tocar los componentes. */
export function irAMercadoPago(url: string): void {
  window.location.assign(url);
}

/**
 * "Pagar con Mercado Pago": pide a la API la preferencia del pedido (la misma si ya existe) y redirige. La API
 * decide si el pedido es pagable; si venció o ya está pagado, se avisa con `alCambiar` para refrescar la pantalla.
 */
export function BotonPagar({
  orderId,
  alCambiar,
  texto = 'Pagar con Mercado Pago',
}: {
  orderId: string;
  alCambiar?: () => void;
  texto?: string;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enCurso = useRef(false);

  const pagar = async () => {
    if (enCurso.current) return;
    enCurso.current = true;
    setEnviando(true);
    setError(null);
    try {
      const { urlPago } = await iniciarPago(orderId);
      irAMercadoPago(urlPago);
      // La página se descarga al redirigir: el botón sigue bloqueado hasta entonces (evita el doble toque).
    } catch (e) {
      if (
        e instanceof ApiError &&
        (e.codigo === 'PEDIDO_EXPIRADO' || e.codigo === 'PEDIDO_NO_PAGABLE')
      ) {
        alCambiar?.();
      }
      setError(
        e instanceof ApiError && e.codigo === 'PEDIDO_EXPIRADO'
          ? 'El tiempo para pagar este pedido terminó.'
          : e instanceof ApiError && e.codigo === 'PEDIDO_NO_PAGABLE'
            ? 'Este pedido ya no se puede pagar.'
            : e instanceof ApiError && e.codigo === 'PAGO_PROVEEDOR_NO_DISPONIBLE'
              ? 'Mercado Pago no responde ahora. Tu pedido sigue reservado: inténtalo de nuevo en unos minutos.'
              : mensajeDeError(e),
      );
      enCurso.current = false;
      setEnviando(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {error && <Alerta>{error}</Alerta>}
      <Boton
        cargando={enviando}
        textoCargando="Abriendo Mercado Pago…"
        onClick={() => void pagar()}
      >
        {texto}
      </Boton>
    </div>
  );
}
