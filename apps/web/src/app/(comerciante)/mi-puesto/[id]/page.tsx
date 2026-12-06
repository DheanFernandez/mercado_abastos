'use client';

import {
  EstadoPuesto,
  aCamposDeError,
  tiendaSchema,
  type PuestoPropio,
  type Tienda,
} from '@mercado/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense, useId, useState } from 'react';
import { ImagenTienda } from '@/components/catalogo/imagen-tienda';
import { Campo } from '@/components/form/campo';
import { EditorHorario, aEditable, aHorario } from '@/components/market/editor-horario';
import { InsigniaEstadoPuesto, InsigniaTienda } from '@/components/market/insignia-estado';
import { Alerta, Boton, CargandoPagina, EnlaceBoton, Pantalla, Tarjeta } from '@/components/ui/ui';
import { camposDeError, esAccesoDenegado, mensajeDeError } from '@/lib/errores';
import { ROTULO_DIA } from '@/lib/formato';
import { abrirCerrarMiTienda, editarMiTienda, miPuesto } from '@/lib/market/api';
import { useCarga } from '@/lib/use-carga';

type Props = { puesto: PuestoPropio; alCambiar: () => void };

/** Formulario de la tienda (FR-019, FR-020): nombre, descripción y horario de lunes a domingo. */
function EdicionTienda({ puesto, alCambiar }: Props) {
  const idDescripcion = useId();
  const [nombre, setNombre] = useState(puesto.store.name);
  const [descripcion, setDescripcion] = useState(puesto.store.description ?? '');
  const [dias, setDias] = useState(() => aEditable(puesto.store.hours));
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setOk(false);
    setError(null);
    const resultado = tiendaSchema.safeParse({
      name: nombre,
      description: descripcion,
      hours: aHorario(dias),
    });
    if (!resultado.success) {
      const campos = Object.fromEntries(
        aCamposDeError(resultado.error).map((c) => [c.campo, c.mensaje]),
      );
      setErrores(campos);
      setError('Revisa los datos marcados e inténtalo de nuevo.');
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      await editarMiTienda(puesto.id, resultado.data);
      setOk(true);
      alCambiar();
    } catch (fallo) {
      setErrores(camposDeError(fallo));
      setError(mensajeDeError(fallo));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Mi tienda</h2>
      <form onSubmit={(e) => void guardar(e)} noValidate className="flex flex-col gap-4">
        {error && <Alerta>{error}</Alerta>}
        {ok && <Alerta tipo="ok">Tienda guardada.</Alerta>}
        <Campo
          etiqueta="Nombre comercial del puesto"
          value={nombre}
          onChange={(e) => {
            setNombre(e.target.value);
            setOk(false);
          }}
          error={errores.name}
          ayuda="Entre 2 y 60 caracteres; es el nombre que verán los clientes junto al código del puesto."
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={idDescripcion} className="text-sm font-semibold">
            Descripción (opcional)
          </label>
          <textarea
            id={idDescripcion}
            rows={3}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            aria-invalid={errores.description ? true : undefined}
            className={`w-full min-w-0 rounded-control border bg-background px-3 py-2 text-base ${
              errores.description ? 'border-error' : 'border-borde'
            }`}
          />
          {errores.description ? (
            <p role="alert" className="text-sm text-error">
              {errores.description}
            </p>
          ) : (
            <p className="text-sm text-secundario">Hasta 500 caracteres.</p>
          )}
        </div>
        <EditorHorario dias={dias} errores={errores} alCambiar={setDias} />
        <Boton type="submit" cargando={enviando} textoCargando="Guardando…">
          Guardar tienda
        </Boton>
      </form>
    </Tarjeta>
  );
}

/** Abrir o cerrar la tienda (FR-021). Solo se abre con el puesto ACTIVO. */
function Apertura({ puesto, alCambiar }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const abierta = puesto.store.isOpen;

  const cambiar = async () => {
    setEnviando(true);
    setError(null);
    try {
      await abrirCerrarMiTienda(puesto.id, { isOpen: !abierta });
      alCambiar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Atención</h2>
      <InsigniaTienda abierta={puesto.store.isOpenEffective} motivo={puesto.store.closedReason} />
      {error && <Alerta>{error}</Alerta>}
      <Boton
        variante={abierta ? 'secundario' : 'primario'}
        disabled={!abierta && !puesto.canOpenStore}
        cargando={enviando}
        textoCargando={abierta ? 'Cerrando…' : 'Abriendo…'}
        onClick={() => void cambiar()}
      >
        {abierta ? 'Cerrar tienda' : 'Abrir tienda'}
      </Boton>
    </Tarjeta>
  );
}

/** Puesto suspendido: la tienda se muestra, pero no se edita ni se abre (FR-021). */
function TiendaSoloLectura({ tienda }: { tienda: Tienda }) {
  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Mi tienda</h2>
      <InsigniaTienda abierta={tienda.isOpenEffective} motivo={tienda.closedReason} />
      <dl className="flex flex-col gap-3 text-sm">
        <div>
          <dt className="font-semibold">Nombre</dt>
          <dd className="break-words">{tienda.name}</dd>
        </div>
        <div>
          <dt className="font-semibold">Descripción</dt>
          <dd className="break-words">{tienda.description ?? 'Sin descripción.'}</dd>
        </div>
        <div>
          <dt className="font-semibold">Horario</dt>
          <dd>
            <ul>
              {tienda.hours.map((d) => (
                <li key={d.day} className="flex justify-between gap-3 py-0.5">
                  <span>{ROTULO_DIA[d.day]}</span>
                  <span>{d.closed ? 'Cerrado' : `${d.opensAt} – ${d.closesAt}`}</span>
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
    </Tarjeta>
  );
}

/** El mismo aviso para un puesto ajeno o inexistente: la API responde igual en ambos casos (RB-01). */
function SinAcceso() {
  return (
    <Pantalla
      titulo="No tienes acceso a este puesto"
      descripcion="Solo puedes ver y editar los puestos asociados a tu cuenta."
    >
      <EnlaceBoton href="/mi-puesto">Ir a mis puestos</EnlaceBoton>
    </Pantalla>
  );
}

function Detalle() {
  const { id } = useParams<{ id: string }>();
  const { datos, error, cargando, recargar } = useCarga(
    () =>
      miPuesto(id).catch((e: unknown) => {
        if (esAccesoDenegado(e)) return null;
        throw e;
      }),
    id,
  );

  if (cargando) return <CargandoPagina />;
  if (error) {
    return (
      <Pantalla titulo="Mi puesto">
        <Alerta>{error}</Alerta>
        <Link href="/mi-puesto" className="underline">
          Volver a mis puestos
        </Link>
      </Pantalla>
    );
  }
  if (!datos) return <SinAcceso />;

  const suspendido = datos.status === EstadoPuesto.SUSPENDIDO;
  return (
    <Pantalla
      titulo={datos.store.name}
      descripcion={`${datos.sectorName} · N.º ${datos.number} · ${datos.code}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <InsigniaEstadoPuesto estado={datos.status} />
      </div>
      {suspendido && (
        <Alerta tipo="info">
          El puesto está suspendido: tu tienda es de solo lectura. Contacta a la administración.
        </Alerta>
      )}
      {datos.status === EstadoPuesto.INACTIVO && (
        <Alerta tipo="info">
          El puesto no está activo: puedes preparar tu tienda, pero no abrirla todavía.
        </Alerta>
      )}
      <EnlaceBoton href={`/mi-puesto/${encodeURIComponent(datos.id)}/productos`}>
        Mis productos
      </EnlaceBoton>
      <EnlaceBoton href="/mi-puesto/pedidos">Pedidos de mis clientes</EnlaceBoton>
      {suspendido || !datos.canEditStore ? (
        <>
          <ImagenTienda
            puestoId={datos.id}
            nombre={datos.store.name}
            imageUrl={datos.store.imageUrl}
            editable={false}
            alCambiar={recargar}
          />
          <TiendaSoloLectura tienda={datos.store} />
        </>
      ) : (
        <>
          <Apertura puesto={datos} alCambiar={recargar} />
          <ImagenTienda
            puestoId={datos.id}
            nombre={datos.store.name}
            imageUrl={datos.store.imageUrl}
            editable
            alCambiar={recargar}
          />
          {/* Sin remontar al guardar: el formulario ya tiene lo guardado y conserva el aviso. */}
          <EdicionTienda key={datos.id} puesto={datos} alCambiar={recargar} />
        </>
      )}
    </Pantalla>
  );
}

export default function PaginaMiPuesto() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <Detalle />
    </Suspense>
  );
}
