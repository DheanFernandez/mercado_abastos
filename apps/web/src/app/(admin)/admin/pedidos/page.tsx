'use client';

import { Alerta, Boton, Cargando, Pantalla } from '@/components/ui/ui';
import { CabeceraPedido, ResumenSubpedido } from '@/components/pedidos/resumen-pedido';
import { listarTodosLosPedidos } from '@/lib/pedidos/api';
import { usePaginado } from '@/lib/use-paginado';

/** Todos los pedidos del mercado, solo lectura (FR-022). */
export default function PaginaPedidosAdmin() {
  const lista = usePaginado(listarTodosLosPedidos, 'admin-pedidos');
  return (
    <Pantalla
      titulo="Pedidos"
      descripcion="Solo lectura. Cada pedido muestra su estado de pago."
      ancho="max-w-3xl"
    >
      {lista.cargando && <Cargando />}
      {lista.error && <Alerta>{lista.error}</Alerta>}
      {!lista.cargando && !lista.error && lista.items.length === 0 && (
        <Alerta tipo="info">Todavía no hay pedidos.</Alerta>
      )}
      {lista.items.length > 0 && (
        <ul className="flex flex-col gap-4">
          {lista.items.map((pedido) => (
            <li
              key={pedido.id}
              className="flex flex-col gap-3 rounded-tarjeta border border-borde border-l-[3px] border-l-marca shadow-tarjeta p-3"
            >
              <CabeceraPedido pedido={pedido} />
              {pedido.subOrders.map((sub) => (
                <ResumenSubpedido key={sub.id} subpedido={sub} />
              ))}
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
