'use client';

import Link from 'next/link';
import { Alerta, Boton, Cargando, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { CabeceraPedido } from '@/components/pedidos/resumen-pedido';
import { listarMisPedidos } from '@/lib/pedidos/api';
import { usePaginado } from '@/lib/use-paginado';

/** Mis pedidos (FR-020): del más reciente al más antiguo, con el estado general derivado de sus puestos. */
export default function PaginaMisPedidos() {
  const lista = usePaginado(listarMisPedidos, 'mis-pedidos');
  return (
    <Pantalla titulo="Mis pedidos" ancho="max-w-3xl">
      {lista.cargando && <Cargando />}
      {lista.error && <Alerta>{lista.error}</Alerta>}
      {!lista.cargando && !lista.error && lista.items.length === 0 && (
        <>
          <Alerta tipo="info">Todavía no hiciste ningún pedido.</Alerta>
          <EnlaceBoton href="/" variante="primario">
            Ver las tiendas
          </EnlaceBoton>
        </>
      )}
      {lista.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {lista.items.map((pedido) => (
            <li key={pedido.id}>
              <Link
                href={`/pedidos/${pedido.id}`}
                className="flex flex-col gap-2 rounded-xl border border-black/10 p-3 dark:border-white/15"
              >
                <CabeceraPedido pedido={pedido} />
                <span className="text-sm break-words text-zinc-600 dark:text-zinc-400">
                  {pedido.subOrders.map((s) => s.stall.name).join(' · ')}
                </span>
              </Link>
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
