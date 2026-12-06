'use client';

import type { EntregaRepartidor } from '@mercado/shared';
import { useState } from 'react';
import { Campo } from '@/components/form/campo';
import { EstadoBadge } from '@/components/ui/estado-badge';
import { Alerta, Boton } from '@/components/ui/ui';
import { formatoCantidadTexto } from '@/lib/carrito/cantidad';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { entregarPedido, recogerSubpedido } from '@/lib/entregas/api';
import { ApiError, mensajeDeError } from '@/lib/errores';
import { fechaLima } from '@/lib/formato';
import { etiquetaPuesto } from '@/lib/nombre-puesto';

/** "PIN incorrecto. Te quedan 3 intentos." */
function mensajePin(e: unknown): string {
  if (e instanceof ApiError && e.codigo === 'PIN_INCORRECTO') {
    const restantes = Number(e.detalles.intentosRestantes);
    return Number.isFinite(restantes)
      ? `PIN incorrecto. Te quedan ${restantes} ${restantes === 1 ? 'intento' : 'intentos'}.`
      : 'PIN incorrecto.';
  }
  return mensajeDeError(e);
}

/**
 * Un pedido del repartidor (spec 009): puestos a visitar con el monto que debe pagar a cada uno, "Recogido" por
 * puesto (solo si el comerciante lo marcó listo) y "Entregar" con el PIN del cliente cuando todo está recogido.
 * El pago al puesto (Yape/Plin/efectivo) ocurre fuera de la app; "Recogido" solo lo registra.
 */
export function TarjetaEntrega({
  entrega,
  alActualizar,
}: {
  entrega: EntregaRepartidor;
  alActualizar: (entrega: EntregaRepartidor) => void;
}) {
  const [enCurso, setEnCurso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [errorPin, setErrorPin] = useState<string | null>(null);

  const recoger = async (subOrderId: string) => {
    if (enCurso) return;
    setEnCurso(subOrderId);
    setError(null);
    try {
      alActualizar(await recogerSubpedido(entrega.orderId, subOrderId));
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnCurso(null);
    }
  };

  const entregar = async () => {
    if (enCurso) return;
    if (!/^[0-9]{4}$/.test(pin)) {
      setErrorPin('El PIN tiene 4 dígitos.');
      return;
    }
    setEnCurso('entregar');
    setErrorPin(null);
    try {
      alActualizar(await entregarPedido(entrega.orderId, pin));
      setPin('');
    } catch (e) {
      setErrorPin(mensajePin(e));
      if (e instanceof ApiError && e.codigo === 'ENTREGA_BLOQUEADA')
        alActualizar({ ...entrega, blocked: true });
    } finally {
      setEnCurso(null);
    }
  };

  const vivos = entrega.stops.filter((s) => s.status !== 'CANCELADO' && s.status !== 'RECHAZADO');

  return (
    <section
      aria-label={`Pedido ${entrega.code}`}
      data-estado={entrega.status}
      className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-background shadow-sm p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Pedido <span className="font-mono tracking-wider">{entrega.code}</span>
        </h2>
        <EstadoBadge
          entrada={{
            tipo: 'pedido',
            estado: entrega.status,
            pago: 'PAGADO',
            subpedidos: entrega.stops.map((s) => s.status),
          }}
        />
      </div>
      <p className="flex flex-wrap justify-between gap-2 text-sm text-secundario">
        <span>Tomado {fechaLima(entrega.assignedAt)}</span>
        <span className="font-semibold text-texto">
          Ganas {formatoPrecio(entrega.shippingCents)}
        </span>
      </p>

      {entrega.customer && (
        <div className="rounded-control bg-superficie p-3 text-sm">
          <p className="font-semibold break-words">Cliente: {entrega.customer.name}</p>
          <p className="break-words">Dirección: {entrega.customer.address ?? 'Sin dirección'}</p>
          {entrega.customer.phone && (
            <a href={`tel:${entrega.customer.phone}`} className="underline">
              {entrega.customer.phone}
            </a>
          )}
        </div>
      )}

      {error && <Alerta>{error}</Alerta>}
      <ul className="flex flex-col gap-3">
        {vivos.map((stop) => (
          <li
            key={stop.subOrderId}
            data-estado={stop.status}
            className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-background shadow-sm p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold break-words">
                {etiquetaPuesto({ code: stop.stallCode, name: stop.stallName })}
                {stop.sector ? <span className="font-normal"> · {stop.sector}</span> : null}
              </p>
              <EstadoBadge entrada={{ tipo: 'subpedido', estado: stop.status, pago: 'PAGADO' }} />
            </div>
            <ul className="flex flex-col gap-0.5 text-sm">
              {stop.items.map((i) => (
                <li key={i.name} className="break-words">
                  {i.name} · {formatoCantidadTexto(i.quantity, i.saleMode)}
                </li>
              ))}
            </ul>
            <p className="flex justify-between gap-3 text-sm font-semibold">
              <span>{stop.settled ? 'Pagado al puesto' : 'Pagar al puesto'}</span>
              <span className="tabular-nums">{formatoPrecio(stop.amountToPayCents)}</span>
            </p>
            {stop.canPickup && (
              <Boton
                className="h-12 w-full text-base"
                cargando={enCurso === stop.subOrderId}
                textoCargando="Registrando…"
                disabled={enCurso !== null}
                onClick={() => void recoger(stop.subOrderId)}
              >
                Recogido
              </Boton>
            )}
            {!stop.canPickup && stop.status !== 'RECOGIDO' && stop.status !== 'ENTREGADO' && (
              <p className="text-xs text-secundario">
                Aún no está listo: espera a que el puesto lo marque.
              </p>
            )}
          </li>
        ))}
      </ul>

      {entrega.active && entrega.blocked && (
        <Alerta>
          La entrega está bloqueada por demasiados intentos. Pide al administrador que la libere.
        </Alerta>
      )}
      {entrega.active && !entrega.blocked && entrega.canDeliver && (
        <div className="flex flex-col gap-2" role="group" aria-label="Entregar pedido">
          <Campo
            etiqueta="PIN del cliente"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            pattern="[0-9]{4}"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
            error={errorPin ?? undefined}
            ayuda={`El cliente lo ve en su pedido. Te quedan ${entrega.attemptsLeft} intentos.`}
          />
          <Boton
            className="h-12 w-full text-base"
            cargando={enCurso === 'entregar'}
            textoCargando="Entregando…"
            disabled={enCurso !== null}
            onClick={() => void entregar()}
          >
            Entregar
          </Boton>
        </div>
      )}
      {entrega.active && !entrega.canDeliver && !entrega.blocked && (
        <p className="text-xs text-secundario">
          Podrás entregar cuando hayas recogido todos los puestos.
        </p>
      )}
      {!entrega.active && entrega.deliveredAt && (
        <Alerta tipo="ok">Entregado {fechaLima(entrega.deliveredAt)}.</Alerta>
      )}
    </section>
  );
}
