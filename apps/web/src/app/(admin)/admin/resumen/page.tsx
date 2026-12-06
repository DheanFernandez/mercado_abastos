'use client';

import type { PedidoOperativo } from '@mercado/shared';
import { useState, type ReactNode } from 'react';
import { Campo } from '@/components/form/campo';
import { codigoCorto } from '@/components/entregas/tarjeta-entrega';
import { Alerta, Boton, Cargando, Pantalla } from '@/components/ui/ui';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { desbloquearEntrega, liberarAsignacion, verResumen } from '@/lib/entregas/api';
import { mensajeDeError } from '@/lib/errores';
import { fechaLima } from '@/lib/formato';
import { useCarga } from '@/lib/use-carga';
import { etiquetaPuesto } from '@/lib/nombre-puesto';

/** Día de hoy en Lima (AAAA-MM-DD) y N días antes, para el filtro por defecto. */
const diaLima = (desfaseDias = 0): string =>
  new Date(Date.now() - 5 * 3_600_000 - desfaseDias * 86_400_000).toISOString().slice(0, 10);

function Cifra({ etiqueta, valor, prueba }: { etiqueta: string; valor: string; prueba: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-tarjeta border border-borde border-l-[3px] border-l-marca shadow-tarjeta p-3">
      <span className="text-sm text-secundario">{etiqueta}</span>
      <span className="text-lg font-semibold tabular-nums" data-testid={prueba}>
        {valor}
      </span>
    </div>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

/** Un pedido por revisar, con "Liberar asignación" y "Desbloquear entrega" donde corresponde. */
function FilaOperativa({ pedido, alCambiar }: { pedido: PedidoOperativo; alCambiar: () => void }) {
  const [enCurso, setEnCurso] = useState<'liberar' | 'desbloquear' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ejecutar = async (accion: 'liberar' | 'desbloquear') => {
    if (enCurso) return;
    setEnCurso(accion);
    setError(null);
    try {
      await (accion === 'liberar'
        ? liberarAsignacion(pedido.orderId)
        : desbloquearEntrega(pedido.orderId));
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnCurso(null);
    }
  };

  return (
    <li className="flex flex-col gap-2 rounded-tarjeta border border-borde border-l-[3px] border-l-marca shadow-tarjeta p-3 text-sm">
      <p className="flex flex-wrap justify-between gap-2">
        <span className="font-semibold">Pedido {codigoCorto(pedido.orderId)}</span>
        <span>Pagado {fechaLima(pedido.paidAt)}</span>
      </p>
      <p className="text-secundario">
        {pedido.courierName ? `Repartidor: ${pedido.courierName}` : 'Sin repartidor'} ·{' '}
        {pedido.hours} h desde el pago{pedido.blocked ? ' · Entrega bloqueada' : ''}
      </p>
      {error && <Alerta>{error}</Alerta>}
      <div className="flex flex-wrap gap-2">
        {pedido.canRelease && (
          <Boton
            variante="secundario"
            className="flex-1"
            cargando={enCurso === 'liberar'}
            textoCargando="Liberando…"
            onClick={() => void ejecutar('liberar')}
          >
            Liberar asignación
          </Boton>
        )}
        {pedido.blocked && (
          <Boton
            className="flex-1"
            cargando={enCurso === 'desbloquear'}
            textoCargando="Desbloqueando…"
            onClick={() => void ejecutar('desbloquear')}
          >
            Desbloquear entrega
          </Boton>
        )}
      </div>
    </li>
  );
}

function ListaOperativa({
  pedidos,
  vacio,
  alCambiar,
}: {
  pedidos: PedidoOperativo[];
  vacio: string;
  alCambiar: () => void;
}) {
  if (pedidos.length === 0) return <Alerta tipo="info">{vacio}</Alerta>;
  return (
    <ul className="flex flex-col gap-2">
      {pedidos.map((p) => (
        <FilaOperativa key={p.orderId} pedido={p} alCambiar={alCambiar} />
      ))}
    </ul>
  );
}

/**
 * "Resumen" del admin (spec 009, FR-012): totales del rango (cobrado, reembolsado, pagado a puestos), ganancia por
 * repartidor y lo que necesita atención ahora (sin repartidor, atascados, entregas bloqueadas).
 */
export default function PaginaResumen() {
  const [desde, setDesde] = useState(diaLima(6));
  const [hasta, setHasta] = useState(diaLima());
  const { datos, error, cargando, recargar } = useCarga(
    () => verResumen(desde, hasta),
    `resumen-${desde}-${hasta}`,
  );

  return (
    <Pantalla
      titulo="Resumen"
      descripcion="Dinero cobrado, pagado a los puestos y entregas, en el rango elegido."
      ancho="max-w-3xl"
    >
      <div className="grid grid-cols-2 gap-3">
        <Campo
          etiqueta="Desde"
          type="date"
          value={desde}
          max={hasta}
          onChange={(e) => setDesde(e.target.value)}
        />
        <Campo
          etiqueta="Hasta"
          type="date"
          value={hasta}
          min={desde}
          onChange={(e) => setHasta(e.target.value)}
        />
      </div>
      {cargando && <Cargando />}
      {error && <Alerta>{error}</Alerta>}
      {datos && (
        <>
          <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-3">
            <Cifra
              etiqueta="Total cobrado"
              valor={formatoPrecio(datos.collectedCents)}
              prueba="cobrado"
            />
            <Cifra
              etiqueta="Total reembolsado"
              valor={formatoPrecio(datos.refundedCents)}
              prueba="reembolsado"
            />
            <Cifra
              etiqueta="Pagado a puestos"
              valor={formatoPrecio(datos.settledCents)}
              prueba="liquidado"
            />
          </div>

          <Seccion titulo="Pagado a cada puesto">
            {datos.byStall.length === 0 ? (
              <Alerta tipo="info">Aún no se pagó a ningún puesto en este rango.</Alerta>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {datos.byStall.map((p) => (
                  <li key={p.stallCode} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">
                      {etiquetaPuesto({ code: p.stallCode, name: p.stallName })} · {p.subOrders}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatoPrecio(p.settledCents)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Seccion>

          <Seccion titulo="Ganancia por repartidor">
            {datos.byCourier.length === 0 ? (
              <Alerta tipo="info">Aún no hay entregas en este rango.</Alerta>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {datos.byCourier.map((c) => (
                  <li key={c.courierId} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">
                      {c.courierName} · {c.deliveredOrders}{' '}
                      {c.deliveredOrders === 1 ? 'entrega' : 'entregas'}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatoPrecio(c.earningsCents)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Seccion>

          <Seccion titulo="Pagados sin repartidor">
            <ListaOperativa
              pedidos={datos.unassigned}
              vacio="No hay pedidos pagados esperando repartidor."
              alCambiar={recargar}
            />
          </Seccion>
          <Seccion titulo="Pedidos atascados (más de 2 h sin recoger)">
            <ListaOperativa
              pedidos={datos.stuck}
              vacio="No hay pedidos atascados."
              alCambiar={recargar}
            />
          </Seccion>
          <Seccion titulo="Entregas bloqueadas">
            <ListaOperativa
              pedidos={datos.blocked}
              vacio="No hay entregas bloqueadas."
              alCambiar={recargar}
            />
          </Seccion>
        </>
      )}
    </Pantalla>
  );
}
