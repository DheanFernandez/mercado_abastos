'use client';

import {
  EstadoProducto,
  EstadoPuesto,
  MAX_IMAGENES_PRODUCTO,
  type ImagenProducto,
  type Producto,
} from '@mercado/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AjusteStock } from '@/components/catalogo/ajuste-stock';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';
import { ProductoEdicionForm } from '@/components/catalogo/producto-form';
import { SelectorImagen } from '@/components/catalogo/selector-imagen';
import { Alerta, Boton, CargandoPagina, EnlaceBoton, Pantalla, Tarjeta } from '@/components/ui/ui';
import {
  cambiarEstadoProducto,
  confirmarImagenProducto,
  listarCategorias,
  marcarImagenPrincipal,
  permisoSubidaImagenProducto,
  quitarImagenProducto,
  verProducto,
} from '@/lib/catalogo/api';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { esAccesoDenegado, mensajeDeError } from '@/lib/errores';
import { subirImagen } from '@/lib/imagenes/subir';
import { miPuesto } from '@/lib/market/api';
import { useCarga } from '@/lib/use-carga';

type Comun = { puestoId: string; producto: Producto; alCambiar: () => void; bloqueado: boolean };

/** Activar o desactivar (FR-006). Repetir el mismo estado no cambia nada. */
function Estado({ puestoId, producto, alCambiar, bloqueado }: Comun) {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const activo = producto.status === EstadoProducto.ACTIVO;

  const cambiar = async () => {
    setEnviando(true);
    setError(null);
    try {
      await cambiarEstadoProducto(
        puestoId,
        producto.id,
        activo ? EstadoProducto.INACTIVO : EstadoProducto.ACTIVO,
      );
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Estado</h2>
      <p>
        {activo
          ? 'El producto está activo.'
          : 'El producto está inactivo: no se muestra a los clientes.'}
      </p>
      {error && <Alerta>{error}</Alerta>}
      <Boton
        variante="secundario"
        disabled={bloqueado}
        cargando={enviando}
        textoCargando="Guardando…"
        onClick={() => void cambiar()}
      >
        {activo ? 'Desactivar producto' : 'Activar producto'}
      </Boton>
    </Tarjeta>
  );
}

function TarjetaImagen({
  puestoId,
  producto,
  imagen,
  alCambiar,
  bloqueado,
}: Comun & { imagen: ImagenProducto }) {
  const [error, setError] = useState<string | null>(null);
  const [haciendo, setHaciendo] = useState<'principal' | 'quitar' | null>(null);

  const hacer = async (accion: 'principal' | 'quitar') => {
    setHaciendo(accion);
    setError(null);
    try {
      if (accion === 'principal') await marcarImagenPrincipal(puestoId, producto.id, imagen.id);
      else await quitarImagenProducto(puestoId, producto.id, imagen.id);
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setHaciendo(null);
    }
  };

  return (
    <li className="flex flex-col gap-2 rounded-tarjeta border border-borde border-l-[3px] border-l-naranja shadow-tarjeta p-2">
      <MiniaturaProducto
        url={imagen.url}
        alt={`Foto ${imagen.position} de ${producto.name}`}
        tamano="grande"
      />
      {imagen.isPrimary && (
        <span className="text-center text-xs font-semibold">Imagen principal</span>
      )}
      {error && <Alerta>{error}</Alerta>}
      <div className="flex flex-col gap-2">
        {!imagen.isPrimary && (
          <Boton
            variante="secundario"
            disabled={bloqueado}
            cargando={haciendo === 'principal'}
            textoCargando="Guardando…"
            onClick={() => void hacer('principal')}
            className="h-10 px-2 text-sm"
          >
            Hacer principal
          </Boton>
        )}
        <Boton
          variante="secundario"
          disabled={bloqueado}
          cargando={haciendo === 'quitar'}
          textoCargando="Quitando…"
          onClick={() => void hacer('quitar')}
          className="h-10 px-2 text-sm"
          aria-label={`Quitar foto ${imagen.position}`}
        >
          Quitar
        </Boton>
      </div>
    </li>
  );
}

/** Hasta 3 fotos; la primera que se sube es la principal (FR-015 a FR-018). */
function Imagenes(props: Comun) {
  const { puestoId, producto, alCambiar, bloqueado } = props;
  const completo = producto.images.length >= MAX_IMAGENES_PRODUCTO;
  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Fotos</h2>
      <p className="text-sm text-secundario">
        Hasta {MAX_IMAGENES_PRODUCTO} fotos JPG, PNG o WebP. Se reducen solas antes de subirlas.
      </p>
      {producto.images.length === 0 ? (
        <div className="max-w-40">
          <MiniaturaProducto url={null} alt="" tamano="grande" />
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3">
          {producto.images.map((imagen) => (
            <TarjetaImagen key={imagen.id} {...props} imagen={imagen} />
          ))}
        </ul>
      )}
      {completo ? (
        <Alerta tipo="info">
          Ya tienes {MAX_IMAGENES_PRODUCTO} fotos. Quita una para añadir otra.
        </Alerta>
      ) : (
        <SelectorImagen
          etiqueta="Añadir foto"
          deshabilitado={bloqueado}
          alElegir={async (archivo, alCambiarEtapa) => {
            await subirImagen(
              archivo,
              (datos) => permisoSubidaImagenProducto(puestoId, producto.id, datos),
              (datos) => confirmarImagenProducto(puestoId, producto.id, datos),
              alCambiarEtapa,
            );
            alCambiar();
          }}
        />
      )}
    </Tarjeta>
  );
}

function Detalle() {
  const { id, productId } = useParams<{ id: string; productId: string }>();
  const producto = useCarga(
    () =>
      verProducto(id, productId).catch((e: unknown) => {
        if (esAccesoDenegado(e)) return null;
        throw e;
      }),
    `${id}|${productId}`,
  );
  const puesto = useCarga(() => miPuesto(id).catch(() => null), `puesto|${id}`);
  const categorias = useCarga(listarCategorias, 'categorias');
  const volver = `/mi-puesto/${encodeURIComponent(id)}/productos`;

  if (producto.cargando || puesto.cargando || categorias.cargando) return <CargandoPagina />;
  if (producto.error) {
    return (
      <Pantalla titulo="Producto">
        <Alerta>{producto.error}</Alerta>
        <Link href={volver} className="underline">
          Volver a los productos
        </Link>
      </Pantalla>
    );
  }
  if (!producto.datos) {
    return (
      <Pantalla
        titulo="No tienes acceso a este puesto"
        descripcion="Solo puedes ver y editar los puestos asociados a tu cuenta."
      >
        <EnlaceBoton href="/mi-puesto">Ir a mis puestos</EnlaceBoton>
      </Pantalla>
    );
  }

  const datos = producto.datos;
  const bloqueado = puesto.datos ? puesto.datos.status !== EstadoPuesto.ACTIVO : false;
  const comun: Comun = { puestoId: id, producto: datos, alCambiar: producto.recargar, bloqueado };
  return (
    <Pantalla
      titulo={datos.name}
      descripcion={`${datos.presentation} · ${formatoPrecio(datos.priceCents)}`}
    >
      <Link href={volver} className="text-sm underline">
        Volver a los productos
      </Link>
      {bloqueado && (
        <Alerta tipo="info">
          El puesto no está activo: puedes ver el producto, pero no cambiarlo.
        </Alerta>
      )}
      <Estado {...comun} />
      <Tarjeta>
        <h2 className="text-lg font-semibold">Datos del producto</h2>
        <ProductoEdicionForm
          key={datos.id}
          puestoId={id}
          producto={datos}
          categorias={categorias.datos ?? []}
          alGuardar={producto.recargar}
          deshabilitado={bloqueado}
        />
      </Tarjeta>
      <Imagenes {...comun} />
      <AjusteStock
        puestoId={id}
        producto={datos}
        alCambiar={producto.recargar}
        deshabilitado={bloqueado}
      />
    </Pantalla>
  );
}

export default function PaginaProducto() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <Detalle />
    </Suspense>
  );
}
