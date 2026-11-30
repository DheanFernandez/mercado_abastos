'use client';

import type { EntregaRepartidor, MisEntregas } from '@mercado/shared';
import { useState } from 'react';
import { TarjetaEntrega } from '@/components/entregas/tarjeta-entrega';
import { Alerta, CargandoPagina, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { listarMisEntregas } from '@/lib/entregas/api';
import { useCarga } from '@/lib/use-carga';

/** "Mis entregas" del repartidor (spec 009, FR-004): sus pedidos, activos primero, y lo que lleva ganado. */
export default function PaginaMisEntregas() {
  const { datos, error, cargando, recargar } = useCarga(listarMisEntregas, 'mis-entregas');
  const [cambios, setCambios] = useState<Record<string, EntregaRepartidor>>({});

  if (cargando) return <CargandoPagina />;
  if (error || !datos) {
    return (
      <Pantalla titulo="Mis entregas" ancho="max-w-3xl">
        <Alerta>{error ?? 'No se pudieron cargar tus entregas.'}</Alerta>
      </Pantalla>
    );
  }
  const lista: MisEntregas = datos;
  const items = lista.items.map((e) => cambios[e.orderId] ?? e);
  const activos = items.filter((e) => e.active);
  const terminados = items.filter((e) => !e.active);
  const actualizar = (nuevo: EntregaRepartidor) => {
    setCambios((c) => ({ ...c, [nuevo.orderId]: nuevo }));
    // La ganancia y los contadores cambian al entregar: se vuelven a pedir.
    if (!nuevo.active) recargar();
  };

  return (
    <Pantalla
      titulo="Mis entregas"
      descripcion={`Llevas ${activos.length} de ${lista.maxActive} pedidos activos.`}
      ancho="max-w-3xl"
    >
      <p className="flex flex-wrap justify-between gap-2 rounded-tarjeta border border-borde border-l-[3px] border-l-verde shadow-tarjeta p-3 text-sm">
        <span>Entregados: {lista.deliveredCount}</span>
        <span className="font-semibold" data-testid="ganancia">
          Ganancia: {formatoPrecio(lista.earningsCents)}
        </span>
      </p>
      {activos.length === 0 && (
        <Alerta tipo="info">No tienes pedidos activos. Toma uno en «Disponibles».</Alerta>
      )}
      {activos.map((e) => (
        <TarjetaEntrega key={e.orderId} entrega={e} alActualizar={actualizar} />
      ))}
      <EnlaceBoton href="/entregas/disponibles">Ver pedidos disponibles</EnlaceBoton>
      {terminados.length > 0 && (
        <>
          <h2 className="text-lg font-semibold">Entregados</h2>
          {terminados.map((e) => (
            <TarjetaEntrega key={e.orderId} entrega={e} alActualizar={actualizar} />
          ))}
        </>
      )}
    </Pantalla>
  );
}
