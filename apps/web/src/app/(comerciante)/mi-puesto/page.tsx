'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { InsigniaEstadoPuesto, InsigniaTienda } from '@/components/market/insignia-estado';
import { Alerta, CargandoPagina, Pantalla } from '@/components/ui/ui';
import { misPuestos } from '@/lib/market/api';
import { useCarga } from '@/lib/use-carga';

/** Mi puesto (FR-032): la lista de mis puestos; con uno solo, va directo a él. */
export default function PaginaMisPuestos() {
  const router = useRouter();
  const { datos, error, cargando } = useCarga(misPuestos, 'mis-puestos');
  const unico = datos?.length === 1 ? datos[0] : undefined;

  useEffect(() => {
    if (unico) router.replace(`/mi-puesto/${unico.id}`);
  }, [unico, router]);

  if (cargando || unico) return <CargandoPagina />;
  return (
    <Pantalla titulo="Mi puesto">
      {error && <Alerta>{error}</Alerta>}
      {datos && datos.length === 0 && (
        <Alerta tipo="info">
          Aún no tienes un puesto asociado. Contacta a la administración del mercado.
        </Alerta>
      )}
      {datos && datos.length > 1 && (
        <ul className="flex flex-col gap-3">
          {datos.map((p) => (
            <li key={p.id}>
              <Link
                href={`/mi-puesto/${p.id}`}
                className="flex flex-col gap-1 rounded-tarjeta border border-borde border-l-[3px] border-l-naranja shadow-tarjeta p-3"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold break-words">{p.storeName}</span>
                  <InsigniaEstadoPuesto estado={p.status} />
                </span>
                <span className="text-sm break-words">
                  {p.sectorName} · N.º {p.number} · {p.code}
                </span>
                <InsigniaTienda abierta={p.isOpenEffective} motivo={p.closedReason} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Pantalla>
  );
}
