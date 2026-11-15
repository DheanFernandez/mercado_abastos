'use client';

import { ESTADOS_PUESTO, type EstadoPuesto, type PuestoPlano } from '@mercado/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Selector } from '@/components/form/campo';
import { InsigniaEstadoPuesto, InsigniaTienda } from '@/components/market/insignia-estado';
import { Alerta, Cargando, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { ROTULO_ESTADO_PUESTO } from '@/lib/formato';
import { listarSectores, verPlano } from '@/lib/market/api';
import { useCarga } from '@/lib/use-carga';

function FilaPuesto({ puesto }: { puesto: PuestoPlano }) {
  return (
    <li>
      <Link
        href={`/admin/puestos/${puesto.id}`}
        className="flex flex-col gap-1 rounded-xl border border-black/10 p-3 dark:border-white/15"
      >
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            N.º {puesto.number} · {puesto.code}
          </span>
          <InsigniaEstadoPuesto estado={puesto.status} />
        </span>
        <span className="text-sm break-words">{puesto.storeName}</span>
        <span className="text-sm break-words text-zinc-600 dark:text-zinc-400">
          {puesto.merchant ? puesto.merchant.name : 'Sin comerciante'}
        </span>
        <InsigniaTienda abierta={puesto.isOpenEffective} motivo={puesto.closedReason} />
      </Link>
    </li>
  );
}

/** Plano digital (FR-009): puestos agrupados por sector, con filtros de sector y estado. */
export default function PaginaPlano() {
  const [sectorId, setSectorId] = useState('');
  const [status, setStatus] = useState('');
  const sectores = useCarga(listarSectores, 'sectores');
  const clave = `${sectorId}|${status}`;
  const plano = useCarga(
    () =>
      verPlano({ sectorId: sectorId || undefined, status: (status || undefined) as EstadoPuesto }),
    clave,
  );

  return (
    <Pantalla titulo="Plano de puestos" ancho="max-w-3xl">
      <div className="grid grid-cols-2 gap-3">
        <EnlaceBoton href="/admin/puestos/nuevo" variante="primario">
          Nuevo puesto
        </EnlaceBoton>
        <EnlaceBoton href="/admin/sectores">Sectores</EnlaceBoton>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Selector
          etiqueta="Sector"
          value={sectorId}
          onChange={(e) => setSectorId(e.target.value)}
          opciones={[
            { valor: '', texto: 'Todos' },
            ...(sectores.datos ?? []).map((s) => ({ valor: s.id, texto: s.name })),
          ]}
        />
        <Selector
          etiqueta="Estado"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          opciones={[
            { valor: '', texto: 'Todos' },
            ...ESTADOS_PUESTO.map((s) => ({ valor: s, texto: ROTULO_ESTADO_PUESTO[s] })),
          ]}
        />
      </div>

      {plano.error && <Alerta>{plano.error}</Alerta>}
      {plano.cargando && <Cargando />}
      {plano.datos && plano.datos.length === 0 && (
        <Alerta tipo="info">
          {sectorId || status ? 'No hay puestos con esos filtros.' : 'Aún no hay sectores.'}
        </Alerta>
      )}
      {plano.datos?.map((sector) => (
        <section key={sector.id} className="flex flex-col gap-3" aria-label={sector.name}>
          <h2 className="text-lg font-semibold break-words">{sector.name}</h2>
          {sector.stalls.length === 0 ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">Sin puestos.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {sector.stalls.map((p) => (
                <FilaPuesto key={p.id} puesto={p} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </Pantalla>
  );
}
