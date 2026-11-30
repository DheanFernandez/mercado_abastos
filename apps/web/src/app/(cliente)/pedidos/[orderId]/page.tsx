'use client';

import type { Pedido } from '@mercado/shared';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { BotonPagar } from '@/components/pagos/boton-pagar';
import { ContadorExpiracion } from '@/components/pagos/contador-expiracion';
import { ListaReembolsos } from '@/components/pagos/lista-reembolsos';
import { Alerta, Boton, CargandoPagina, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { CabeceraPedido, ResumenSubpedido } from '@/components/pedidos/resumen-pedido';
import { mensajeDeError } from '@/lib/errores';
import { cancelarPedidoNoPagado, verPagoPedido } from '@/lib/pagos/api';
import { useAutoVerificarPago } from '@/lib/pagos/use-auto-verificar-pago';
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
          <p className="text-sm font-semibold">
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

/** "Cancelar pedido" de un pedido sin pagar: el stock vuelve y no hay nada que reembolsar (spec 008, FR-022). */
function CancelarPedidoNoPagado({
  orderId,
  alCancelar,
}: {
  orderId: string;
  alCancelar: () => void;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancelar = async () => {
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await cancelarPedidoNoPagado(orderId);
      alCancelar();
    } catch (e) {
      setError(mensajeDeError(e));
      setConfirmando(false);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {error && <Alerta>{error}</Alerta>}
      {!confirmando ? (
        <Boton variante="secundario" onClick={() => setConfirmando(true)}>
          Cancelar pedido
        </Boton>
      ) : (
        <div
          role="group"
          aria-label="Confirmar cancelación del pedido"
          className="flex flex-col gap-2"
        >
          <p className="text-sm font-semibold">
            ¿Cancelar todo el pedido? Aún no lo pagaste: los productos vuelven a estar disponibles.
          </p>
          <Boton
            variante="peligro"
            cargando={enviando}
            textoCargando="Cancelando…"
            onClick={() => void cancelar()}
          >
            Sí, cancelar el pedido
          </Boton>
          <Boton variante="secundario" disabled={enviando} onClick={() => setConfirmando(false)}>
            No, mantener
          </Boton>
        </div>
      )}
    </div>
  );
}

/** Detalle de un pedido (FR-020): estado por puesto, pago, reembolsos, ítems, total y "Cancelar" donde se puede. */
function DetallePedido() {
  const { orderId } = useParams<{ orderId: string }>();
  const { datos, error, cargando, recargar } = useCarga(
    () => verMiPedido(orderId),
    `pedido-${orderId}`,
  );
  const pago = useCarga(() => verPagoPedido(orderId), `pago-${orderId}`);
  const [actualizado, setActualizado] = useState<Pedido | null>(null);
  const pedido = actualizado?.id === orderId ? actualizado : datos;
  const refrescar = () => {
    setActualizado(null);
    recargar();
    pago.recargar();
  };
  // Un pedido sin pagar solo se cancela entero; los puestos se cancelan una vez que el pedido está pagado.
  const sinPagar =
    pedido?.paymentStatus === 'PENDIENTE_PAGO' || pedido?.paymentStatus === 'RECHAZADO_PAGO';
  useAutoVerificarPago(pedido ? [pedido] : [], refrescar);

  if (cargando) return <CargandoPagina />;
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
      {sinPagar && (
        <section
          aria-label="Pago pendiente"
          className="flex flex-col gap-3 rounded-tarjeta border border-pendiente-borde p-4"
        >
          <h2 className="text-lg font-semibold">
            {pedido.paymentStatus === 'RECHAZADO_PAGO'
              ? 'Tu pago fue rechazado'
              : 'Falta pagar tu pedido'}
          </h2>
          <p className="text-sm">
            Los puestos empiezan a preparar tu pedido cuando se confirma el pago de todo el pedido
            (productos de todos los puestos más el envío).
          </p>
          {pedido.paymentExpiresAt && (
            <ContadorExpiracion expiraEn={pedido.paymentExpiresAt} alVencer={refrescar} />
          )}
          <BotonPagar
            orderId={pedido.id}
            alCambiar={refrescar}
            texto={
              pedido.paymentStatus === 'RECHAZADO_PAGO'
                ? 'Reintentar el pago'
                : 'Pagar con Mercado Pago'
            }
          />
          <CancelarPedidoNoPagado orderId={pedido.id} alCancelar={refrescar} />
        </section>
      )}
      <p className="text-sm break-words">Entrega en: {pedido.deliveryAddress ?? 'Sin dirección'}</p>
      {pedido.deliveryPin && (
        <section
          aria-label="PIN de entrega"
          className="flex flex-col gap-1 rounded-tarjeta border border-exito-borde bg-exito-fondo p-4"
        >
          <h2 className="text-lg font-semibold">Tu PIN de entrega</h2>
          <p
            data-testid="pin-entrega"
            className="text-4xl font-semibold tracking-[0.3em] tabular-nums"
            aria-label={`PIN ${pedido.deliveryPin.split('').join(' ')}`}
          >
            {pedido.deliveryPin}
          </p>
          <p className="text-sm">
            Díselo al repartidor solo cuando te entregue tu pedido. No lo compartas antes.
          </p>
        </section>
      )}
      {pago.datos && <ListaReembolsos reembolsos={pago.datos.reembolsos} />}
      <div className="flex flex-col gap-3">
        {pedido.subOrders.map((sub) => (
          <ResumenSubpedido key={sub.id} subpedido={sub}>
            {sub.status === 'PENDIENTE' && !sinPagar && (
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
    <Suspense fallback={<CargandoPagina />}>
      <DetallePedido />
    </Suspense>
  );
}
