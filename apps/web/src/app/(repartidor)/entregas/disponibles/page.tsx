'use client';

import type { PedidoDisponible } from '@mercado/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { codigoCorto } from '@/components/entregas/tarjeta-entrega';
import { Alerta, Boton, Cargando, Pantalla } from '@/components/ui/ui';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { listarDisponibles, tomarPedido } from '@/lib/entregas/api';
import { mensajeDeError } from '@/lib/errores';
import { fechaLima } from '@/lib/formato';
import { useCarga } from '@/lib/use-carga';
import { etiquetaPuesto } from '@/lib/nombre-puesto';

function TarjetaDisponible({
  pedido,
  alTomar,
}: {
  pedido: PedidoDisponible;
  alTomar: (orderId: string) => Promise<void>;
}) {
  const [enviando, setEnviando] = useState(false);
  return (
    <section
      aria-label={`Pedido ${codigoCorto(pedido.orderId)}`}
      className="flex flex-col gap-2 rounded-tarjeta border border-borde border-l-[3px] border-l-verde shadow-tarjeta p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Pedido {codigoCorto(pedido.orderId)}</h2>
        <span className="font-semibold">Ganas {formatoPrecio(pedido.shippingCents)}</span>
      </div>
      <p className="text-sm text-secundario">Pagado {fechaLima(pedido.paidAt)}</p>
      <ul className="flex flex-col gap-1 text-sm">
        {pedido.stops.map((s) => (
          <li key={s.stallCode} className="break-words">
            {etiquetaPuesto({ code: s.stallCode, name: s.stallName })}
            {s.sector ? ` · ${s.sector}` : ''} · {s.itemCount}{' '}
            {s.itemCount === 1 ? 'producto' : 'productos'}
          </li>
        ))}
      </ul>
      <Boton
        cargando={enviando}
        textoCargando="Tomando…"
        onClick={() => {
          setEnviando(true);
          void alTomar(pedido.orderId).finally(() => setEnviando(false));
        }}
      >
        Tomar pedido
      </Boton>
    </section>
  );
}

/** "Pedidos disponibles" (spec 009, FR-001): pagados y sin repartidor. Tomar es atómico: si otro llegó antes, avisa. */
export default function PaginaDisponibles() {
  const router = useRouter();
  const { datos, error, cargando, recargar } = useCarga(listarDisponibles, 'disponibles');
  const [aviso, setAviso] = useState<string | null>(null);

  const tomar = async (orderId: string) => {
    setAviso(null);
    try {
      await tomarPedido(orderId);
      router.push('/entregas');
    } catch (e) {
      setAviso(mensajeDeError(e));
      recargar();
    }
  };

  return (
    <Pantalla
      titulo="Pedidos disponibles"
      descripcion="Pedidos ya pagados que nadie ha tomado."
      ancho="max-w-3xl"
    >
      {aviso && <Alerta>{aviso}</Alerta>}
      {cargando && <Cargando />}
      {error && <Alerta>{error}</Alerta>}
      {datos && datos.items.length === 0 && (
        <Alerta tipo="info">No hay pedidos disponibles por ahora.</Alerta>
      )}
      {datos?.items.map((p) => (
        <TarjetaDisponible key={p.orderId} pedido={p} alTomar={tomar} />
      ))}
      <Boton variante="secundario" onClick={recargar}>
        Actualizar
      </Boton>
    </Pantalla>
  );
}
