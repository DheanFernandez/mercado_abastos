'use client';

import {
  ESTADOS_PUESTO,
  EstadoPuesto,
  Rol,
  altaUsuarioSchema,
  edicionPuestoSchema,
  type PaginaUsuarios,
  type PuestoDetalle,
  type Usuario,
} from '@mercado/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Campo, Selector } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { MiniaturaProducto } from '@/components/catalogo/miniatura-producto';
import { InsigniaEstadoPuesto, InsigniaTienda } from '@/components/market/insignia-estado';
import { CampoMotivo } from '@/components/market/formulario-motivo';
import { Alerta, Boton, Cargando, Pantalla, Tarjeta } from '@/components/ui/ui';
import { api } from '@/lib/auth/api-client';
import { camposDeError, mensajeDeError } from '@/lib/errores';
import { ROTULO_ESTADO, ROTULO_ESTADO_PUESTO, fechaLima } from '@/lib/formato';
import {
  asignarComerciante,
  cambiarEstadoPuesto,
  editarPuesto,
  historialAsociaciones,
  listarSectores,
  verPuesto,
} from '@/lib/market/api';
import { useCarga } from '@/lib/use-carga';

type Props = { puesto: PuestoDetalle; alCambiar: () => void };

/** Motivo opcional: vacío no se envía (la API decide si hace falta, FR-006 y FR-014). */
const conMotivo = (motivo: string) => (motivo.trim() ? { reason: motivo } : {});

function Datos({ puesto, alCambiar }: Props) {
  const [ok, setOk] = useState(false);
  const sectores = useCarga(listarSectores, 'sectores');
  const f = useFormulario(
    edicionPuestoSchema,
    { sectorId: puesto.sectorId, number: puesto.number },
    async (datos) => {
      await editarPuesto(puesto.id, datos);
      setOk(true);
      alCambiar();
    },
    // Solo lo que cambió; el código no se edita (FR-004).
    (v) => ({
      ...(v.sectorId !== puesto.sectorId ? { sectorId: v.sectorId } : {}),
      ...(v.number.trim().toUpperCase() !== puesto.number ? { number: v.number } : {}),
    }),
  );

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Ubicación</h2>
      <form
        onSubmit={(e) => {
          setOk(false);
          f.enviar(e);
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        {f.error && <Alerta>{f.error}</Alerta>}
        {ok && <Alerta tipo="ok">Ubicación guardada.</Alerta>}
        <Selector
          etiqueta="Sector"
          value={f.valores.sectorId}
          onChange={f.cambiar('sectorId')}
          error={f.errores.sectorId}
          opciones={(sectores.datos ?? [{ id: puesto.sectorId, name: puesto.sectorName }]).map(
            (s) => ({ valor: s.id, texto: s.name }),
          )}
        />
        <Campo
          etiqueta="Número"
          value={f.valores.number}
          onChange={f.cambiar('number')}
          error={f.errores.number}
          autoCapitalize="characters"
        />
        <Boton type="submit" cargando={f.enviando} textoCargando="Guardando…">
          Guardar ubicación
        </Boton>
      </form>
    </Tarjeta>
  );
}

function Estado({ puesto, alCambiar }: Props) {
  const otros = ESTADOS_PUESTO.filter((s) => s !== puesto.status);
  const [estado, setEstado] = useState<EstadoPuesto>(otros[0] ?? EstadoPuesto.ACTIVO);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<{ general: string; motivo?: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cambiar = async () => {
    setEnviando(true);
    setError(null);
    try {
      await cambiarEstadoPuesto(puesto.id, { status: estado, ...conMotivo(motivo) });
      setMotivo('');
      alCambiar();
    } catch (e) {
      setError({ general: mensajeDeError(e), motivo: camposDeError(e).reason });
    } finally {
      setEnviando(false);
    }
  };

  const exigeMotivo =
    estado === EstadoPuesto.SUSPENDIDO || puesto.status === EstadoPuesto.SUSPENDIDO;
  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Estado</h2>
      <p className="text-sm">
        Ahora: <InsigniaEstadoPuesto estado={puesto.status} />
      </p>
      {error && <Alerta>{error.general}</Alerta>}
      <Selector
        etiqueta="Nuevo estado"
        value={estado}
        onChange={(e) => setEstado(e.target.value as EstadoPuesto)}
        opciones={otros.map((s) => ({ valor: s, texto: ROTULO_ESTADO_PUESTO[s] }))}
      />
      <CampoMotivo
        etiqueta="Motivo del cambio de estado"
        value={motivo}
        onChange={setMotivo}
        error={error?.motivo}
        opcional={!exigeMotivo}
      />
      {estado !== EstadoPuesto.ACTIVO && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          La tienda del puesto se cerrará en el mismo cambio.
        </p>
      )}
      <Boton
        variante={estado === EstadoPuesto.SUSPENDIDO ? 'peligro' : 'primario'}
        cargando={enviando}
        textoCargando="Cambiando…"
        onClick={() => void cambiar()}
      >
        Pasar a {ROTULO_ESTADO_PUESTO[estado].toLowerCase()}
      </Boton>
    </Tarjeta>
  );
}

/** Buscar un comerciante por nombre o email (FR-013) para asociarlo o reasignar el puesto. */
function BuscarComerciante({
  textoAccion,
  alElegir,
}: {
  textoAccion: string;
  alElegir: (u: Usuario) => Promise<void>;
}) {
  const [q, setQ] = useState('');
  const [consulta, setConsulta] = useState<string | null>(null);
  const resultados = useCarga(
    () =>
      consulta === null
        ? Promise.resolve(null)
        : api<PaginaUsuarios>(
            `/users?${new URLSearchParams({ role: Rol.COMERCIANTE, q: consulta, pageSize: '10' })}`,
          ),
    consulta ?? '',
  );
  const [eligiendo, setEligiendo] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setConsulta(q.trim());
        }}
        className="flex flex-col gap-3"
      >
        <Campo
          etiqueta="Buscar comerciante por nombre o email"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Boton type="submit" variante="secundario">
          Buscar
        </Boton>
      </form>
      {resultados.error && <Alerta>{resultados.error}</Alerta>}
      {consulta !== null && resultados.cargando && <Cargando texto="Buscando…" />}
      {resultados.datos && resultados.datos.items.length === 0 && (
        <Alerta tipo="info">No hay comerciantes con esa búsqueda.</Alerta>
      )}
      {resultados.datos && resultados.datos.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {resultados.datos.items.map((u) => (
            <li
              key={u.id}
              className="flex flex-col gap-2 rounded-xl border border-black/10 p-3 dark:border-white/15"
            >
              <span className="font-medium break-words">{u.name}</span>
              <span className="text-sm break-all text-zinc-600 dark:text-zinc-400">{u.email}</span>
              <span className="text-sm">{ROTULO_ESTADO[u.status]}</span>
              <Boton
                variante="secundario"
                cargando={eligiendo === u.id}
                textoCargando="Guardando…"
                disabled={eligiendo !== null}
                onClick={() => {
                  setEligiendo(u.id);
                  void alElegir(u).finally(() => setEligiendo(null));
                }}
              >
                {textoAccion} a {u.name}
              </Boton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Alta de un comerciante nuevo (spec 001) y su asociación al puesto (FR-013). */
function NuevoComerciante({ alCrear }: { alCrear: (u: Usuario) => Promise<void> }) {
  const f = useFormulario(
    altaUsuarioSchema,
    { name: '', email: '', phone: '', role: Rol.COMERCIANTE },
    async (datos, { limpiar }) => {
      const creado = await api<Usuario>('/users', { metodo: 'POST', cuerpo: datos });
      limpiar();
      await alCrear(creado);
    },
  );

  return (
    <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
      <h3 className="font-semibold">O crea un comerciante nuevo</h3>
      {f.error && <Alerta>{f.error}</Alerta>}
      <Campo
        etiqueta="Nombre completo"
        value={f.valores.name}
        onChange={f.cambiar('name')}
        error={f.errores.name}
      />
      <Campo
        etiqueta="Email"
        type="email"
        inputMode="email"
        value={f.valores.email}
        onChange={f.cambiar('email')}
        error={f.errores.email}
      />
      <Campo
        etiqueta="Celular"
        type="tel"
        inputMode="numeric"
        value={f.valores.phone}
        onChange={f.cambiar('phone')}
        error={f.errores.phone}
      />
      <Boton type="submit" cargando={f.enviando} textoCargando="Creando…">
        Crear y asociar
      </Boton>
    </form>
  );
}

function Comerciante({ puesto, alCambiar }: Props) {
  const [motivo, setMotivo] = useState('');
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [errorMotivo, setErrorMotivo] = useState<string | undefined>();
  const [quitando, setQuitando] = useState(false);
  const actual = puesto.merchant;

  const asignar = async (merchantId: string | null): Promise<boolean> => {
    setAviso(null);
    setErrorMotivo(undefined);
    try {
      await asignarComerciante(puesto.id, { merchantId, ...conMotivo(motivo) });
      setMotivo('');
      alCambiar();
      return true;
    } catch (e) {
      setAviso({ tipo: 'error', texto: mensajeDeError(e) });
      setErrorMotivo(camposDeError(e).reason);
      return false;
    }
  };

  const alCrear = async (u: Usuario) => {
    if (await asignar(u.id)) return;
    // FR-013: la cuenta queda creada aunque falle la asociación.
    setAviso((previo) => ({
      tipo: 'error',
      texto: `La cuenta de ${u.email} quedó creada y recibirá su enlace de activación, pero no se pudo asociar al puesto: ${previo?.texto ?? ''} Puedes buscarla y asociarla.`,
    }));
  };

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Comerciante</h2>
      {actual ? (
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-base font-medium break-words">{actual.name}</span>
          <span className="break-all text-zinc-600 dark:text-zinc-400">{actual.email}</span>
          <span>Cuenta: {ROTULO_ESTADO[actual.status]}</span>
        </div>
      ) : (
        <p className="text-sm">Este puesto no tiene comerciante.</p>
      )}
      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}
      <CampoMotivo
        etiqueta="Motivo del cambio de comerciante"
        value={motivo}
        onChange={setMotivo}
        error={errorMotivo}
        opcional={!actual}
      />
      {actual && (
        <>
          {puesto.status === EstadoPuesto.ACTIVO && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Al quitarlo, el puesto pasa a inactivo y su tienda se cierra.
            </p>
          )}
          <Boton
            variante="peligro"
            cargando={quitando}
            textoCargando="Quitando…"
            onClick={() => {
              setQuitando(true);
              void asignar(null).finally(() => setQuitando(false));
            }}
          >
            Quitar comerciante
          </Boton>
        </>
      )}
      <BuscarComerciante
        textoAccion={actual ? 'Reasignar' : 'Asociar'}
        alElegir={async (u) => {
          await asignar(u.id);
        }}
      />
      {!actual && <NuevoComerciante alCrear={alCrear} />}
    </Tarjeta>
  );
}

function Historial({ puestoId, version }: { puestoId: string; version: string }) {
  const { datos, error } = useCarga(
    () => historialAsociaciones(puestoId),
    `${puestoId}|${version}`,
  );
  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Historial de comerciantes</h2>
      {error && <Alerta>{error}</Alerta>}
      {datos && datos.length === 0 && <p className="text-sm">Sin asociaciones.</p>}
      {datos && datos.length > 0 && (
        <ul className="flex flex-col gap-3 text-sm">
          {datos.map((a) => (
            <li key={`${a.merchant.id}-${a.startedAt}`} className="break-words">
              <strong>{a.merchant.name}</strong>
              <br />
              Desde {fechaLima(a.startedAt)}
              {a.startReason && ` · ${a.startReason}`}
              {a.endedAt && (
                <>
                  <br />
                  Hasta {fechaLima(a.endedAt)}
                  {a.endReason && ` · ${a.endReason}`}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-zinc-600 dark:text-zinc-400">Horas de Lima.</p>
    </Tarjeta>
  );
}

function Detalle() {
  const { id } = useParams<{ id: string }>();
  const { datos, error, cargando, recargar } = useCarga(() => verPuesto(id), id);

  if (cargando) return <Cargando />;
  if (error || !datos) {
    return (
      <Pantalla titulo="Puesto">
        <Alerta>{error ?? 'No encontramos este puesto.'}</Alerta>
        <Link href="/admin/puestos" className="underline">
          Volver al plano
        </Link>
      </Pantalla>
    );
  }

  // Cambia con cada modificación: remonta los formularios con los datos nuevos.
  const version = `${datos.status}|${datos.merchant?.id ?? ''}|${datos.sectorId}|${datos.number}`;
  return (
    <Pantalla
      titulo={`Puesto ${datos.code}`}
      descripcion={`${datos.sectorName} · N.º ${datos.number}`}
    >
      <Link href="/admin/puestos" className="text-sm underline">
        Volver al plano
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <InsigniaEstadoPuesto estado={datos.status} />
        <InsigniaTienda abierta={datos.store.isOpenEffective} motivo={datos.store.closedReason} />
      </div>
      <div className="flex items-center gap-3">
        <MiniaturaProducto url={datos.store.imageUrl} alt={`Imagen de ${datos.store.name}`} />
        <p className="text-sm break-words">Tienda: {datos.store.name}</p>
      </div>
      <Comerciante key={`c|${version}`} puesto={datos} alCambiar={recargar} />
      <Estado key={`e|${version}`} puesto={datos} alCambiar={recargar} />
      <Datos key={`d|${version}`} puesto={datos} alCambiar={recargar} />
      <Historial puestoId={datos.id} version={version} />
    </Pantalla>
  );
}

export default function PaginaPuesto() {
  return (
    <Suspense fallback={<Cargando />}>
      <Detalle />
    </Suspense>
  );
}
