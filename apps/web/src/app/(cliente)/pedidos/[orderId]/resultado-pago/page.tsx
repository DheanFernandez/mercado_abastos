'use client';

import type { VerificarPagoRespuesta } from '@mercado/shared';
import { useParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BotonPagar } from '@/components/pagos/boton-pagar';
import { InsigniaEstadoPago } from '@/components/pagos/insignia-estado-pago';
import { Alerta, Boton, Cargando, CargandoPagina, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { TicketPedido } from '@/components/pedidos/ticket-pedido';
import { mensajeDeError } from '@/lib/errores';
import { verificarPago } from '@/lib/pagos/api';
import { verMiPedido } from '@/lib/pedidos/api';
import { useCarga } from '@/lib/use-carga';

/** Cada cuánto se vuelve a preguntar y hasta cuándo (spec 008, decisión 8). */
const INTERVALO_VERIFICACION_MS = 3_000;
const ESPERA_MAXIMA_MS = 30_000;

type Fase = 'verificando' | 'esperando' | 'terminado' | 'agotado' | 'error';

/** Ticket del pedido recién pagado (FR-016). Si no se pudo cargar, queda el enlace "Ver mi pedido". */
function TicketAprobado({ orderId }: { orderId: string }) {
  const { datos } = useCarga(() => verMiPedido(orderId), `ticket-${orderId}`);
  return datos ? <TicketPedido pedido={datos} /> : null;
}

/**
 * "Resultado del pago": a la que vuelve Mercado Pago (o el cliente a mano). NO depende de los parámetros de la URL
 * —en desarrollo no hay `auto_return` y el cliente llega sin ellos—: siempre le pregunta a la API, que consulta a
 * Mercado Pago y aplica el pago igual que el webhook. Sigue preguntando cada 3 s hasta 30 s mientras esté pendiente.
 */
function ResultadoPago() {
  const { orderId } = useParams<{ orderId: string }>();
  const [fase, setFase] = useState<Fase>('verificando');
  const [resultado, setResultado] = useState<VerificarPagoRespuesta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ronda, setRonda] = useState(0);
  const cancelado = useRef(false);

  const reiniciar = useCallback(() => {
    setFase('verificando');
    setError(null);
    setRonda((r) => r + 1);
  }, []);

  useEffect(() => {
    cancelado.current = false;
    const inicio = Date.now();
    let temporizador: ReturnType<typeof setTimeout> | undefined;

    const preguntar = async () => {
      try {
        const r = await verificarPago(orderId);
        if (cancelado.current) return;
        setResultado(r);
        if (r.estadoPago !== 'PENDIENTE_PAGO') {
          setFase('terminado');
        } else if (Date.now() - inicio >= ESPERA_MAXIMA_MS) {
          setFase('agotado');
        } else {
          setFase('esperando');
          temporizador = setTimeout(() => void preguntar(), INTERVALO_VERIFICACION_MS);
        }
      } catch (e) {
        if (cancelado.current) return;
        setError(mensajeDeError(e));
        setFase('error');
      }
    };
    void preguntar();
    return () => {
      cancelado.current = true;
      if (temporizador) clearTimeout(temporizador);
    };
  }, [orderId, ronda]);

  const enlacePedido = (
    <EnlaceBoton href={`/pedidos/${orderId}`} variante="secundario">
      Ver mi pedido
    </EnlaceBoton>
  );

  if (fase === 'verificando' && !resultado) {
    return (
      <Pantalla titulo="Resultado del pago" ancho="max-w-3xl">
        <Cargando texto="Confirmando tu pago con Mercado Pago…" />
      </Pantalla>
    );
  }

  if (fase === 'error' && !resultado) {
    return (
      <Pantalla titulo="Resultado del pago" ancho="max-w-3xl">
        <Alerta>{error}</Alerta>
        <Boton onClick={reiniciar}>Volver a intentar</Boton>
        <EnlaceBoton href="/pedidos">Ver mis pedidos</EnlaceBoton>
      </Pantalla>
    );
  }

  const estado = resultado?.estadoPago;
  return (
    <Pantalla titulo="Resultado del pago" ancho="max-w-3xl">
      <p className="flex items-center gap-2" aria-live="polite">
        <span className="text-sm text-secundario">Estado del pago:</span>
        <InsigniaEstadoPago estado={estado} />
      </p>

      {resultado?.pagado && (
        <>
          <Alerta tipo="ok">
            <strong>Pago aprobado.</strong> Recibimos tu pago: los puestos ya pueden preparar tu
            pedido.
          </Alerta>
          <TicketAprobado orderId={orderId} />
          <div className="flex flex-wrap gap-2">
            {enlacePedido}
            <EnlaceBoton href="/catalogo">Seguir comprando</EnlaceBoton>
          </div>
        </>
      )}

      {estado === 'RECHAZADO_PAGO' && (
        <>
          <Alerta>
            <strong>Pago rechazado.</strong> Mercado Pago no aprobó el pago. Tu pedido sigue
            reservado: puedes intentarlo de nuevo con otro medio de pago.
          </Alerta>
          <BotonPagar orderId={orderId} alCambiar={reiniciar} texto="Reintentar el pago" />
          {enlacePedido}
        </>
      )}

      {estado === 'PENDIENTE_PAGO' && (
        <>
          {fase === 'agotado' || fase === 'error' ? (
            <Alerta tipo="info">
              {resultado?.pagoEnProceso ? (
                <>
                  <strong>Tu pago está pendiente de confirmación.</strong> Mercado Pago todavía no
                  lo aprobó. Puedes cerrar esta página: el pedido se actualiza solo cuando se
                  confirme.
                </>
              ) : (
                <>
                  <strong>Aún no recibimos tu pago.</strong> Si ya pagaste, espera unos segundos y
                  vuelve a verificar; si no, puedes pagar ahora.
                </>
              )}
            </Alerta>
          ) : (
            <Alerta tipo="info">
              {resultado?.pagoEnProceso
                ? 'Tu pago está pendiente de confirmación. Seguimos revisando…'
                : 'Confirmando tu pago con Mercado Pago… Seguimos revisando.'}
            </Alerta>
          )}
          {(fase === 'agotado' || fase === 'error') && (
            <>
              {error && <Alerta>{error}</Alerta>}
              <Boton variante="secundario" onClick={reiniciar}>
                Verificar de nuevo
              </Boton>
            </>
          )}
          {!resultado?.pagoEnProceso && <BotonPagar orderId={orderId} alCambiar={reiniciar} />}
          {enlacePedido}
        </>
      )}

      {estado === 'EXPIRADO' && (
        <>
          <Alerta>
            <strong>El tiempo para pagar terminó.</strong> El pedido se canceló y los productos
            volvieron a estar disponibles. Si pagaste justo ahora, te devolvemos el dinero.
          </Alerta>
          {enlacePedido}
        </>
      )}

      {estado === 'REEMBOLSADO' && (
        <>
          <Alerta tipo="info">
            Este pedido fue <strong>reembolsado</strong>: te devolvimos el dinero.
          </Alerta>
          {enlacePedido}
        </>
      )}

      {estado === 'NO_APLICA' && (
        <>
          <Alerta tipo="info">Este pedido no se paga en línea.</Alerta>
          {enlacePedido}
        </>
      )}
    </Pantalla>
  );
}

export default function Pagina() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <ResultadoPago />
    </Suspense>
  );
}
