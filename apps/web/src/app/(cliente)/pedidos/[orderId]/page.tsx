'use client';

import type { Pedido } from '@mercado/shared';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Alerta, Boton, Cargando, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { CabeceraPedido, ResumenSubpedido } from '@/components/pedidos/resumen-pedido';
import { mensajeDeError } from '@/lib/errores';
import { cancelarSubpedido, verMiPedido } from '@/lib/pedidos/api';
import { useCarga } from '@/lib/use-carga';

/** "Cancelar" de un subpedido PENDIENTE, con confirmación (FR-016). Devuelve el stock al cancelar. */
function CancelarSubpedido({
  pedido,
  subOrderId,
  alActualizar,
}: {
  pedido: Pedido;
  subOrderId: string;
  alActualizar: (pedido: Pedido) => void;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancelar = async () => {
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      alActualizar(await cancelarSubpedido(pedido.id, subOrderId));
    } catch (e) {
      setError(mensajeDeError(e));
      setConfirmando(false);
      setEnviando(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {error && <Alerta>{error}</Alerta>}
      {!confirmando ? (
        <Boton variante="secundario" onClick={() => setConfirmando(true)}>
          Cancelar este puesto
        </Boton>
      ) : (
        <div role="group" aria-label="Confirmar cancelación" className="flex flex-col gap-2">
          <p className="text-sm font-medium">
            ¿Cancelar este puesto del pedido? Los productos vuelven a estar disponibles.
          </p>
          <Boton
            variante="peligro"
            cargando={enviando}
            textoCargando="Cancelando…"
            onClick={() => void cancelar()}
          >
            Sí, cancelar
          </Boton>
          <Boton variante="secundario" disabled={enviando} onClick={() => setConfirmando(false)}>
            No, mantener
          </Boton>
        </div>
      )}
    </div>
  );
}

/** Detalle de un pedido (FR-020): estado por puesto, ítems, total y "Cancelar" en los PENDIENTES. */
function DetallePedido() {
  const { orderId } = useParams<{ orderId: string }>();
  const { datos, error, cargando } = useCarga(() => verMiPedido(orderId), `pedido-${orderId}`);
  const [actualizado, setActualizado] = useState<Pedido | null>(null);
  const pedido = actualizado?.id === orderId ? actualizado : datos;

  if (cargando) return <Cargando />;
  if (error || !pedido) {
    return (
      <Pantalla titulo="Pedido no encontrado" ancho="max-w-3xl">
        <Alerta tipo="info">No encontramos ese pedido.</Alerta>
        <EnlaceBoton href="/pedidos">Ver mis pedidos</EnlaceBoton>
      </Pantalla>
    );
  }
  return (
    <Pantalla titulo="Tu pedido" ancho="max-w-3xl">
      <CabeceraPedido pedido={pedido} />
      <div className="flex flex-col gap-3">
        {pedido.subOrders.map((sub) => (
          <ResumenSubpedido key={sub.id} subpedido={sub}>
            {sub.status === 'PENDIENTE' && (
              <CancelarSubpedido
                pedido={pedido}
                subOrderId={sub.id}
                alActualizar={setActualizado}
              />
            )}
          </ResumenSubpedido>
        ))}
      </div>
      <EnlaceBoton href="/pedidos">Ver mis pedidos</EnlaceBoton>
    </Pantalla>
  );
}

export default function Pagina() {
  return (
    <Suspense fallback={<Cargando />}>
      <DetallePedido />
    </Suspense>
  );
}
