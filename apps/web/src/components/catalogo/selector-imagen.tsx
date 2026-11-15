'use client';

import { useId, useState } from 'react';
import { Alerta } from '@/components/ui/ui';
import { mensajeDeError } from '@/lib/errores';
import { ErrorImagen } from '@/lib/imagenes/comprimir';
import type { EtapaSubida } from '@/lib/imagenes/subir';

const TEXTO_ETAPA: Record<EtapaSubida, string> = {
  preparando: 'Preparando la imagen…',
  subiendo: 'Subiendo la imagen…',
  registrando: 'Guardando la imagen…',
};

/**
 * Botón para elegir (o tomar) una foto. Muestra el progreso por etapas y los errores de tipo, tamaño o
 * red junto al botón. `alElegir` hace el flujo completo (comprimir, subir, confirmar).
 */
export function SelectorImagen({
  etiqueta,
  deshabilitado = false,
  alElegir,
}: {
  etiqueta: string;
  deshabilitado?: boolean;
  alElegir: (archivo: File, alCambiarEtapa: (etapa: EtapaSubida) => void) => Promise<void>;
}) {
  const id = useId();
  const [etapa, setEtapa] = useState<EtapaSubida | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ocupado = etapa !== null;

  const elegir = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const entrada = e.target;
    const archivo = entrada.files?.[0];
    if (!archivo) return;
    setError(null);
    setEtapa('preparando');
    try {
      await alElegir(archivo, setEtapa);
    } catch (fallo) {
      setError(fallo instanceof ErrorImagen ? fallo.message : mensajeDeError(fallo));
    } finally {
      setEtapa(null);
      // Permite elegir de nuevo la misma foto después de un error.
      entrada.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={id}
        className={`inline-flex h-11 items-center justify-center rounded-lg border border-black/20 px-4 font-medium dark:border-white/25 ${
          deshabilitado || ocupado ? 'opacity-50' : 'cursor-pointer'
        }`}
      >
        {etiqueta}
      </label>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={deshabilitado || ocupado}
        onChange={(e) => void elegir(e)}
        className="sr-only"
      />
      {etapa && <Alerta tipo="info">{TEXTO_ETAPA[etapa]}</Alerta>}
      {error && <Alerta>{error}</Alerta>}
    </div>
  );
}
