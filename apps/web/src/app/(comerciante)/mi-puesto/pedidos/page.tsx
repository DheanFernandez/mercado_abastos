'use client';

import { ESTADOS_SUBPEDIDO, type EstadoSubpedido, type Subpedido } from '@mercado/shared';
import { useState } from 'react';
import { AccionesSubpedido } from '@/components/pedidos/acciones-subpedido';
import { ROTULO_ESTADO_PEDIDO } from '@/components/pedidos/insignia-estado-pedido';
import { ResumenSubpedido, subpedidoReembolsado } from '@/components/pedidos/resumen-pedido';
import { Selector } from '@/components/form/campo';
import { Alerta, Boton, Cargando, Pantalla } from '@/components/ui/ui';
import { fechaLima } from '@/lib/formato';
import { listarBandeja } from '@/lib/pedidos/api';
import { usePaginado } from '@/lib/use-paginado';

type Filtro = EstadoSubpedido | '' | 'HISTORIAL';

/** Estados finales: lo ya resuelto (entregado, cancelado o rechazado, incluidos los reembolsados). */
const ESTADOS_HISTORIAL: readonly EstadoSubpedido[] = ['ENTREGADO', 'CANCELADO', 'RECHAZADO'];

/** ¿Va en la pestaña "Historial"? Lo terminado o reembolsado: se conserva aunque el pedido se haya reembolsado. */
const esHistorial = (sub: Subpedido): boolean =>
  ESTADOS_HISTORIAL.includes(sub.status) || subpedidoReembolsado(sub);

/**
 * Bandeja del comerciante (FR-021, spec 008): solo ve pedidos ya pagados. Filtros por estado y "Historial", que
 * reúne lo terminado y lo reembolsado (el pedido pagado y reembolsado sigue aquí con su etiqueta "Reembolsado").
 */
export default function PaginaBandeja() {
  const [estado, setEstado] = useState<Filtro>('PENDIENTE');
  const lista = usePaginado(
    (cursor) => listarBandeja(estado === 'HISTORIAL' ? undefined : estado || undefined, cursor),
    `bandeja-${estado}`,
  );
  const visibles = estado === 'HISTORIAL' ? lista.items.filter(esHistorial) : lista.items;

  return (
    <Pantalla titulo="Pedidos de mis clientes" ancho="max-w-3xl">
      <Selector
        etiqueta="Estado"
        value={estado}
        onChange={(e) => setEstado(e.target.value as Filtro)}
        opciones={[
          { valor: '', texto: 'Todos' },
          { valor: 'HISTORIAL', texto: 'Historial' },
          ...ESTADOS_SUBPEDIDO.map((s) => ({ valor: s, texto: ROTULO_ESTADO_PEDIDO[s] })),
        ]}
      />
      {lista.cargando && <Cargando />}
      {lista.error && <Alerta>{lista.error}</Alerta>}
      {!lista.cargando && !lista.error && visibles.length === 0 && (
        <Alerta tipo="info">No hay pedidos con ese estado.</Alerta>
      )}
      {visibles.length > 0 && (
        <ul className="flex flex-col gap-3">
          {visibles.map((sub) => (
            <li key={sub.id} className="flex flex-col gap-1">
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                {fechaLima(sub.createdAt)}
              </span>
              <ResumenSubpedido subpedido={sub}>
                <AccionesSubpedido
                  subpedido={sub}
                  alActualizar={(nuevo) =>
                    // Si cambió el estado y ya no coincide con el filtro, deja de mostrarse.
                    lista.reemplazar((items) =>
                      items
                        .map((i) => (i.id === nuevo.id ? nuevo : i))
                        .filter((i) =>
                          estado === 'HISTORIAL' ? esHistorial(i) : !estado || i.status === estado,
                        ),
                    )
                  }
                />
              </ResumenSubpedido>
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
