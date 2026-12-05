'use client';

import Link from 'next/link';
import { BotonPagar } from '@/components/pagos/boton-pagar';
import { ContadorExpiracion } from '@/components/pagos/contador-expiracion';
import { Alerta, Boton, Cargando, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { CabeceraPedido } from '@/components/pedidos/resumen-pedido';
import { useAutoVerificarPago } from '@/lib/pagos/use-auto-verificar-pago';
import { listarMisPedidos } from '@/lib/pedidos/api';
import { usePaginado } from '@/lib/use-paginado';

/**
 * Recarga la lista UNA vez por pedido cuando su cuenta regresiva llega a cero (para ver el estado real). Si el reloj
 * del navegador va adelantado y el servidor aún no lo venció, no se vuelve a recargar en bucle.
 */
function recargarUnaVez(pedidoId: string): void {
  const clave = `venc-${pedidoId}`;
  try {
    if (window.sessionStorage.getItem(clave)) return;
    window.sessionStorage.setItem(clave, '1');
  } catch {
    return; // sin almacenamiento no se arriesga a un bucle
  }
  window.location.reload();
}

/** Mis pedidos (FR-020): del más reciente al más antiguo, con el estado general derivado de sus puestos. */
export default function PaginaMisPedidos() {
  const lista = usePaginado(listarMisPedidos, 'mis-pedidos');
  // Si el aviso de Mercado Pago no llegó, se verifica una vez al cargar y se recarga si el pago ya estaba aprobado.
  useAutoVerificarPago(lista.items, () => window.location.reload());
  return (
    <Pantalla titulo="Mis pedidos" ancho="max-w-3xl">
      {lista.cargando && <Cargando />}
      {lista.error && <Alerta>{lista.error}</Alerta>}
      {!lista.cargando && !lista.error && lista.items.length === 0 && (
        <>
          <Alerta tipo="info">Todavía no hiciste ningún pedido.</Alerta>
          <EnlaceBoton href="/catalogo" variante="primario">
            Ver el catálogo
          </EnlaceBoton>
        </>
      )}
      {lista.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {lista.items.map((pedido) => (
            <li
              key={pedido.id}
              className="flex flex-col gap-3 rounded-tarjeta border border-borde border-l-[3px] border-l-verde shadow-tarjeta p-3"
            >
              <Link href={`/pedidos/${pedido.id}`} className="flex flex-col gap-2">
                <CabeceraPedido pedido={pedido} />
                <span className="text-sm break-words text-secundario">
                  {pedido.subOrders.map((s) => s.stall.name).join(' · ')}
                </span>
              </Link>
              {(pedido.paymentStatus === 'PENDIENTE_PAGO' ||
                pedido.paymentStatus === 'RECHAZADO_PAGO') && (
                <div className="flex flex-col gap-2" data-testid="pago-pendiente">
                  {pedido.paymentExpiresAt && (
                    <ContadorExpiracion
                      expiraEn={pedido.paymentExpiresAt}
                      alVencer={() => recargarUnaVez(pedido.id)}
                    />
                  )}
                  <BotonPagar
                    orderId={pedido.id}
                    alCambiar={() => window.location.reload()}
                    texto={
                      pedido.paymentStatus === 'RECHAZADO_PAGO'
                        ? 'Reintentar el pago'
                        : 'Pagar con Mercado Pago'
                    }
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {lista.hayMas && (
        <Boton
          variante="secundario"
          cargando={lista.cargandoMas}
          textoCargando="Cargando…"
          onClick={lista.cargarMas}
        >
          Cargar más
        </Boton>
      )}
    </Pantalla>
  );
}
