'use client';

import type { ProductoPublico } from '@mercado/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';
import { Disponibilidad } from '@/components/marketplace/disponibilidad';
import { lineaDeProducto } from '@/components/marketplace/tarjeta-producto';
import { SelectorCantidad } from '@/components/marketplace/selector-cantidad';
import { Alerta, Boton, CargandoPagina, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { formatoCantidad, minimoDe } from '@/lib/carrito/cantidad';
import { useCarrito } from '@/lib/carrito/use-carrito';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { verProductoPublico } from '@/lib/marketplace/api';
import { useCarga } from '@/lib/use-carga';
import { etiquetaPuesto } from '@/lib/nombre-puesto';

function Detalle({ producto }: { producto: ProductoPublico }) {
  const { agregar } = useCarrito();
  const [cantidad, setCantidad] = useState(minimoDe(producto.saleMode));
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [principal, setPrincipal] = useState(0);
  const imagenes = producto.images;

  const alAgregar = () => {
    const resultado = agregar(lineaDeProducto(producto, cantidad));
    setAviso(
      resultado.ok
        ? {
            tipo: 'ok',
            texto: `Agregaste ${formatoCantidad(cantidad, producto.saleMode)} al carrito.`,
          }
        : { tipo: 'error', texto: resultado.error },
    );
  };

  return (
    <Pantalla titulo={producto.name} descripcion={producto.category.name}>
      <MiniaturaProducto
        tamano="grande"
        url={imagenes[principal]?.url ?? producto.imageUrl}
        alt={`Foto de ${producto.name}`}
      />
      {imagenes.length > 1 && (
        <ul className="flex flex-wrap gap-2" aria-label="Fotos del producto">
          {imagenes.map((imagen, i) => (
            <li key={imagen.url}>
              <button
                type="button"
                aria-label={`Ver foto ${i + 1}`}
                aria-pressed={i === principal}
                onClick={() => setPrincipal(i)}
                className={`rounded-control ${i === principal ? 'ring-2 ring-foreground' : ''}`}
              >
                <MiniaturaProducto url={imagen.url} alt={`Miniatura ${i + 1}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-2xl font-semibold">
        {formatoPrecio(producto.priceCents)}
        <span className="text-base font-normal text-secundario">
          {producto.saleMode === 'POR_KILO' ? ' por kg' : ' por unidad'}
        </span>
      </p>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Disponibilidad disponible={producto.available} />
        <span>Presentación: {producto.presentation}</span>
      </p>
      {producto.description && <p className="break-words">{producto.description}</p>}
      <p className="text-sm">
        Vendido por{' '}
        <Link href={`/tienda/${producto.store.stallId}`} className="underline">
          {etiquetaPuesto(producto.store)}
        </Link>
      </p>
      {producto.available ? (
        <div className="flex flex-col gap-3">
          <SelectorCantidad
            nombre={producto.name}
            modo={producto.saleMode}
            valor={cantidad}
            alCambiar={setCantidad}
          />
          <Boton onClick={alAgregar}>Agregar al carrito</Boton>
        </div>
      ) : (
        <Alerta tipo="info">Este producto está agotado por ahora.</Alerta>
      )}
      {aviso && (
        <Alerta tipo={aviso.tipo}>
          {aviso.texto}{' '}
          {aviso.tipo === 'ok' && (
            <Link href="/carrito" className="font-semibold underline">
              Ver el carrito
            </Link>
          )}
        </Alerta>
      )}
    </Pantalla>
  );
}

/** Detalle de un producto (FR-004): fotos, precio, modo de venta, disponibilidad y "Agregar al carrito". */
function ProductoPagina() {
  const { productId } = useParams<{ productId: string }>();
  const { datos, error, cargando } = useCarga(
    () => verProductoPublico(productId),
    `producto-${productId}`,
  );
  if (cargando) return <CargandoPagina />;
  if (error || !datos) {
    return (
      <Pantalla titulo="Producto no disponible">
        <Alerta tipo="info">Este producto ya no está disponible.</Alerta>
        <EnlaceBoton href="/catalogo">Ver el catálogo</EnlaceBoton>
      </Pantalla>
    );
  }
  return <Detalle key={datos.id} producto={datos} />;
}

export default function Pagina() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <ProductoPagina />
    </Suspense>
  );
}
