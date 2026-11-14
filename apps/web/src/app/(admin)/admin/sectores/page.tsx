'use client';

import { edicionSectorSchema, sectorSchema, type Sector } from '@mercado/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Cargando, Pantalla, Tarjeta } from '@/components/ui/ui';
import { mensajeDeError } from '@/lib/errores';
import { crearSector, editarSector, eliminarSector, listarSectores } from '@/lib/market/api';
import { useCarga } from '@/lib/use-carga';

/** Descripción vacía: se omite al crear y se envía `null` al editar (para borrarla). */
const descripcionOpcional = (texto: string) => (texto.trim() ? texto : undefined);

function NuevoSector({ alCrear }: { alCrear: () => void }) {
  const [ok, setOk] = useState(false);
  const f = useFormulario(
    sectorSchema,
    { name: '', description: '' },
    async (datos, { limpiar }) => {
      await crearSector(datos);
      limpiar();
      setOk(true);
      alCrear();
    },
    (v) => ({ name: v.name, description: descripcionOpcional(v.description) }),
  );

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Nuevo sector</h2>
      <form
        onSubmit={(e) => {
          setOk(false);
          f.enviar(e);
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        {f.error && <Alerta>{f.error}</Alerta>}
        {ok && <Alerta tipo="ok">Sector creado.</Alerta>}
        <Campo
          etiqueta="Nombre del sector"
          value={f.valores.name}
          onChange={f.cambiar('name')}
          error={f.errores.name}
          ayuda="Entre 2 y 50 caracteres, p. ej. Carnes."
        />
        <Campo
          etiqueta="Descripción (opcional)"
          value={f.valores.description}
          onChange={f.cambiar('description')}
          error={f.errores.description}
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Creando…">
          Crear sector
        </Boton>
      </form>
    </Tarjeta>
  );
}

function EdicionSector({
  sector,
  alTerminar,
}: {
  sector: Sector;
  alTerminar: (cambiado: boolean) => void;
}) {
  const f = useFormulario(
    edicionSectorSchema,
    { name: sector.name, description: sector.description ?? '' },
    async (datos) => {
      await editarSector(sector.id, datos);
      alTerminar(true);
    },
    // Solo lo que cambió (la API exige al menos un campo).
    (v) => ({
      ...(v.name.trim() !== sector.name ? { name: v.name } : {}),
      ...((v.description.trim() || null) !== sector.description
        ? { description: v.description.trim() ? v.description : null }
        : {}),
    }),
  );

  return (
    <form onSubmit={f.enviar} noValidate className="flex flex-col gap-3">
      {f.error && <Alerta>{f.error}</Alerta>}
      <Campo
        etiqueta={`Nombre de ${sector.name}`}
        value={f.valores.name}
        onChange={f.cambiar('name')}
        error={f.errores.name}
      />
      <Campo
        etiqueta="Descripción (opcional)"
        value={f.valores.description}
        onChange={f.cambiar('description')}
        error={f.errores.description}
      />
      <div className="grid grid-cols-2 gap-3">
        <Boton variante="secundario" onClick={() => alTerminar(false)}>
          Cancelar
        </Boton>
        <Boton type="submit" cargando={f.enviando} textoCargando="Guardando…">
          Guardar
        </Boton>
      </div>
    </form>
  );
}

function FilaSector({ sector, alCambiar }: { sector: Sector; alCambiar: () => void }) {
  const [modo, setModo] = useState<'ver' | 'editar' | 'eliminar'>('ver');
  const [error, setError] = useState<string | null>(null);
  const [eliminando, setEliminando] = useState(false);

  const eliminar = async () => {
    setEliminando(true);
    setError(null);
    try {
      await eliminarSector(sector.id);
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
      setModo('ver');
    } finally {
      setEliminando(false);
    }
  };

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-black/10 p-3 dark:border-white/15">
      {modo === 'editar' ? (
        <EdicionSector
          sector={sector}
          alTerminar={(cambiado) => {
            setModo('ver');
            if (cambiado) alCambiar();
          }}
        />
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <span className="font-medium break-words">{sector.name}</span>
            {sector.description && (
              <span className="text-sm break-words text-zinc-600 dark:text-zinc-400">
                {sector.description}
              </span>
            )}
            <span className="text-sm">
              {sector.stallCount === 1 ? '1 puesto' : `${sector.stallCount} puestos`}
            </span>
          </div>
          {error && <Alerta>{error}</Alerta>}
          {modo === 'eliminar' ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm">¿Eliminar el sector {sector.name}?</p>
              <div className="grid grid-cols-2 gap-3">
                <Boton variante="secundario" onClick={() => setModo('ver')}>
                  Cancelar
                </Boton>
                <Boton
                  variante="peligro"
                  cargando={eliminando}
                  textoCargando="Eliminando…"
                  onClick={() => void eliminar()}
                >
                  Eliminar
                </Boton>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Boton variante="secundario" onClick={() => setModo('editar')}>
                Editar
              </Boton>
              <Boton variante="secundario" onClick={() => setModo('eliminar')}>
                Eliminar
              </Boton>
            </div>
          )}
        </>
      )}
    </li>
  );
}

export default function PaginaSectores() {
  const { datos, error, cargando, recargar } = useCarga(listarSectores, 'sectores');

  return (
    <Pantalla titulo="Sectores" descripcion="Zonas del mercado donde están los puestos.">
      <Link href="/admin/puestos" className="text-sm underline">
        Ver el plano de puestos
      </Link>
      <NuevoSector alCrear={recargar} />
      {error && <Alerta>{error}</Alerta>}
      {cargando && !datos && <Cargando />}
      {datos && datos.length === 0 && <Alerta tipo="info">Aún no hay sectores.</Alerta>}
      {datos && datos.length > 0 && (
        <ul className="flex flex-col gap-3">
          {datos.map((s) => (
            <FilaSector
              key={`${s.id}|${s.name}|${s.description}`}
              sector={s}
              alCambiar={recargar}
            />
          ))}
        </ul>
      )}
    </Pantalla>
  );
}
