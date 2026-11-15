'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { inicioDe } from '@/components/acceso';
import { Buscador } from '@/components/marketplace/buscador';
import { TarjetaTienda } from '@/components/marketplace/tarjeta-tienda';
import { Alerta, Cargando, Pantalla } from '@/components/ui/ui';
import { useAuth } from '@/lib/auth/use-auth';
import { listarTiendas } from '@/lib/marketplace/api';
import { useCarga } from '@/lib/use-carga';

/** Portada: las tiendas del mercado y la búsqueda de productos (FR-001, FR-003). Pública. */
export default function Inicio() {
  const { sesion } = useAuth();
  const router = useRouter();
  const { datos, error, cargando } = useCarga(listarTiendas, 'tiendas');

  return (
    <Pantalla
      titulo="Mercado de Abastos"
      descripcion="Compra en varios puestos con un solo carrito."
    >
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {sesion.estado === 'autenticado' && (
          <>
            <span>Hola, {sesion.usuario.name}.</span>
            <Link href={inicioDe(sesion.usuario.role)} className="underline">
              Continuar
            </Link>
          </>
        )}
        {sesion.estado === 'anonimo' && (
          <>
            <Link href="/ingresar" className="underline">
              Ingresar
            </Link>
            <Link href="/registro" className="underline">
              Crear cuenta de cliente
            </Link>
          </>
        )}
      </p>
      <Buscador
        etiqueta="Buscar productos en todo el mercado"
        alBuscar={(q) => router.push(q ? `/buscar?q=${encodeURIComponent(q)}` : '/buscar')}
      />
      <section aria-labelledby="titulo-tiendas" className="flex flex-col gap-3">
        <h2 id="titulo-tiendas" className="text-lg font-semibold">
          Tiendas
        </h2>
        {cargando && <Cargando />}
        {error && <Alerta>{error}</Alerta>}
        {datos && datos.length === 0 && (
          <Alerta tipo="info">Todavía no hay tiendas abiertas en el mercado.</Alerta>
        )}
        {datos && datos.length > 0 && (
          <ul className="flex flex-col gap-3">
            {datos.map((t) => (
              <li key={t.stallId}>
                <TarjetaTienda tienda={t} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </Pantalla>
  );
}
