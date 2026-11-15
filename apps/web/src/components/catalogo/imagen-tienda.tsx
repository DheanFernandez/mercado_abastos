'use client';

import { useState } from 'react';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';
import { SelectorImagen } from '@/components/catalogo/selector-imagen';
import { Alerta, Boton, Tarjeta } from '@/components/ui/ui';
import {
  confirmarImagenTienda,
  permisoSubidaImagenTienda,
  quitarImagenTienda,
} from '@/lib/catalogo/api';
import { mensajeDeError } from '@/lib/errores';
import { subirImagen } from '@/lib/imagenes/subir';

/** Imagen de la tienda con marcador genérico cuando no hay ninguna (spec 002, caso límite "Imagen"). */
export function ImagenTienda({
  puestoId,
  nombre,
  imageUrl,
  editable,
  alCambiar,
}: {
  puestoId: string;
  nombre: string;
  imageUrl: string | null;
  editable: boolean;
  alCambiar: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [quitando, setQuitando] = useState(false);

  const quitar = async () => {
    setQuitando(true);
    setError(null);
    try {
      await quitarImagenTienda(puestoId);
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setQuitando(false);
    }
  };

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Imagen de la tienda</h2>
      <div className="max-w-48">
        <MiniaturaProducto url={imageUrl} alt={`Imagen de ${nombre}`} tamano="grande" />
      </div>
      {editable && (
        <>
          {error && <Alerta>{error}</Alerta>}
          <SelectorImagen
            etiqueta={imageUrl ? 'Cambiar imagen de la tienda' : 'Subir imagen de la tienda'}
            alElegir={async (archivo, alCambiarEtapa) => {
              await subirImagen(
                archivo,
                (datos) => permisoSubidaImagenTienda(puestoId, datos),
                (datos) => confirmarImagenTienda(puestoId, datos),
                alCambiarEtapa,
              );
              alCambiar();
            }}
          />
          {imageUrl && (
            <Boton
              variante="secundario"
              cargando={quitando}
              textoCargando="Quitando…"
              onClick={() => void quitar()}
            >
              Quitar imagen
            </Boton>
          )}
        </>
      )}
    </Tarjeta>
  );
}
