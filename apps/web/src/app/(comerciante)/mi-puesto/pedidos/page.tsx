'use client';

import { ESTADOS_SUBPEDIDO, type EstadoSubpedido } from '@mercado/shared';
import { useState } from 'react';
import { AccionesSubpedido } from '@/components/pedidos/acciones-subpedido';
import { ROTULO_ESTADO_PEDIDO } from '@/components/pedidos/insignia-estado-pedido';
import { ResumenSubpedido } from '@/components/pedidos/resumen-pedido';
import { Selector } from '@/components/form/campo';
import { Alerta, Boton, Cargando, Pantalla } from '@/components/ui/ui';
import { fechaLima } from '@/lib/formato';
import { listarBandeja } from '@/lib/pedidos/api';
import { usePaginado } from '@/lib/use-paginado';

/** Bandeja del comerciante (FR-021): los subpedidos de sus puestos, filtrables por estado. */
export default function PaginaBandeja() {
  const [estado, setEstado] = useState<EstadoSubpedido | ''>('PENDIENTE');
  const lista = usePaginado(
    (cursor) => listarBandeja(estado || undefined, cursor),
    `bandeja-${estado}`,
  );

  return (
    <Pantalla titulo="Pedidos de mis clientes" ancho="max-w-3xl">
      <Selector
        etiqueta="Estado"
        value={estado}
        onChange={(e) => setEstado(e.target.value as EstadoSubpedido | '')}
        opciones={[
          { valor: '', texto: 'Todos' },
          ...ESTADOS_SUBPEDIDO.map((s) => ({ valor: s, texto: ROTULO_ESTADO_PEDIDO[s] })),
        ]}
      />
      {lista.cargando && <Cargando />}
      {lista.error && <Alerta>{lista.error}</Alerta>}
      {!lista.cargando && !lista.error && lista.items.length === 0 && (
        <Alerta tipo="info">No hay pedidos con ese estado.</Alerta>
      )}
      {lista.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {lista.items.map((sub) => (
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
                        .filter((i) => !estado || i.status === estado),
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
