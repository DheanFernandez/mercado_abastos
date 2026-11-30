'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { ProductoNuevoForm } from '@/components/catalogo/producto-form';
import { Alerta, Cargando, CargandoPagina, Pantalla } from '@/components/ui/ui';
import { listarCategorias } from '@/lib/catalogo/api';
import { useCarga } from '@/lib/use-carga';

function Nuevo() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const categorias = useCarga(listarCategorias, 'categorias');
  const volver = `/mi-puesto/${encodeURIComponent(id)}/productos`;

  return (
    <Pantalla titulo="Nuevo producto" descripcion="Después de crearlo podrás añadir sus fotos.">
      <Link href={volver} className="text-sm underline">
        Volver a los productos
      </Link>
      {categorias.error && <Alerta>{categorias.error}</Alerta>}
      {categorias.cargando && <Cargando />}
      {categorias.datos && categorias.datos.length === 0 && (
        <Alerta tipo="info">
          Aún no hay categorías activas. Pide a la administración que cree una.
        </Alerta>
      )}
      {categorias.datos && categorias.datos.length > 0 && (
        <ProductoNuevoForm
          puestoId={id}
          categorias={categorias.datos}
          alCrear={(p) => router.push(`${volver}/${encodeURIComponent(p.id)}`)}
        />
      )}
    </Pantalla>
  );
}

export default function PaginaNuevoProducto() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <Nuevo />
    </Suspense>
  );
}
