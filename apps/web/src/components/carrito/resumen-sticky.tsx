import type { Cotizacion } from '@mercado/shared';
import type { ReactNode } from 'react';
import { Alerta, Boton } from '@/components/ui/ui';
import type { EstadoCotizacion } from '@/lib/carrito/use-cotizacion';
import { formatoPrecio } from '@/lib/catalogo/precio';

function Fila({
  etiqueta,
  valor,
  testid,
  grande = false,
  separada = false,
}: {
  etiqueta: string;
  valor: ReactNode;
  testid: string;
  grande?: boolean;
  separada?: boolean;
}) {
  return (
    <div
      className={`flex justify-between gap-3 ${grande ? 'text-xl font-extrabold' : 'text-sm'} ${separada ? 'border-t border-borde pt-3' : ''}`}
    >
      <dt className={grande ? '' : 'text-secundario'}>{etiqueta}</dt>
      <dd className="tabular-nums" data-testid={testid}>
        {valor}
      </dd>
    </div>
  );
}

/** El importe que devolvió el servidor, "Calculando…" mientras llega, o "—" si no hay cotización. */
function importe(estado: EstadoCotizacion, valor: number | undefined): ReactNode {
  if (estado === 'calculando') {
    return <span className="text-secundario">Calculando…</span>;
  }
  return valor === undefined ? '—' : formatoPrecio(valor);
}

/**
 * Resumen del pedido: productos, puestos, subtotal, envío y total (FR-014). Los importes son los de la cotización
 * del servidor, tal cual: aquí no se suma ni se calcula nada. `acciones` lleva los botones del paso.
 */
export function ResumenSticky({
  estado,
  cotizacion,
  productos,
  puestos,
  mensajeError,
  alReintentar,
  nota,
  acciones,
}: {
  estado: EstadoCotizacion;
  cotizacion: Cotizacion | null;
  productos: number;
  puestos: number;
  mensajeError?: string | null;
  alReintentar?: () => void;
  nota?: ReactNode;
  acciones: ReactNode;
}) {
  return (
    <aside
      id="resumen-pedido"
      aria-label="Resumen del pedido"
      aria-busy={estado === 'calculando'}
      data-testid="resumen"
      className="flex flex-col gap-4 rounded-tarjeta border border-borde bg-background p-4 shadow-md lg:sticky lg:top-24"
    >
      <h2 className="text-lg font-extrabold">Resumen del pedido</h2>
      <dl className="flex flex-col gap-2">
        <Fila etiqueta="Productos" valor={productos} testid="resumen-productos" />
        <Fila etiqueta="Puestos" valor={puestos} testid="resumen-puestos" />
        <Fila
          etiqueta="Subtotal"
          valor={importe(estado, cotizacion?.subtotalCents)}
          testid="resumen-subtotal"
        />
        <Fila
          etiqueta="Envío"
          valor={importe(estado, cotizacion?.shippingCents)}
          testid="resumen-envio"
        />
        <Fila
          etiqueta="Total"
          valor={importe(estado, cotizacion?.totalCents)}
          testid="resumen-total"
          grande
          separada
        />
      </dl>
      {estado === 'error' && mensajeError && (
        <Alerta>
          {mensajeError}
          {alReintentar && (
            <>
              {' '}
              <Boton variante="secundario" className="mt-2 h-9" onClick={alReintentar}>
                Reintentar
              </Boton>
            </>
          )}
        </Alerta>
      )}
      {nota && <p className="text-sm text-secundario">{nota}</p>}
      <div className="flex flex-col gap-2">{acciones}</div>
    </aside>
  );
}
