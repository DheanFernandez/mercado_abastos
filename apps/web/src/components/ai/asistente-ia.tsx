'use client';

import { Rol, type LineaCarrito } from '@mercado/shared';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Alerta, Boton } from '@/components/ui/ui';
import {
  asistenteDisponible,
  consultarAsistente,
  type RespuestaAsistente,
  type SugerenciaIa,
} from '@/lib/ai/api';
import { useAuth } from '@/lib/auth/use-auth';
import { formatoCantidad } from '@/lib/carrito/cantidad';
import { useCarrito } from '@/lib/carrito/use-carrito';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { mensajeDeError } from '@/lib/errores';

/** Pantallas de la tienda donde aparece el botón (solo para clientes). */
const EN_TIENDA = /^\/($|buscar$|tienda\/|producto\/)/;

const aLinea = (s: SugerenciaIa): LineaCarrito => ({
  productId: s.productId,
  stallId: s.puestoId,
  stallCode: s.puestoCodigo,
  stallName: s.puestoNombre,
  nombre: s.nombre,
  modoVenta: s.modoVenta,
  presentacion: s.presentacion,
  precioCentimos: s.precioCentimos,
  cantidadMilesimas: s.cantidadMilesimas,
  imagenUrl: null,
});

/**
 * Botón flotante "✨ Asistente IA" y su panel: el cliente cuenta qué quiere preparar y recibe productos del
 * catálogo para agregar al carrito. Se oculta si el servidor no tiene la IA configurada.
 */
export function AsistenteIa() {
  const { sesion } = useAuth();
  const ruta = usePathname();
  const { agregar } = useCarrito();
  const esCliente = sesion.estado === 'autenticado' && sesion.usuario.role === Rol.CLIENTE;
  const [disponible, setDisponible] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [consultando, setConsultando] = useState(false);
  const [respuesta, setRespuesta] = useState<RespuestaAsistente | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [agregados, setAgregados] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!esCliente) return;
    let vigente = true;
    asistenteDisponible().then(
      (r) => vigente && setDisponible(r.disponible),
      () => vigente && setDisponible(false),
    );
    return () => {
      vigente = false;
    };
  }, [esCliente]);

  if (!esCliente || !disponible || !EN_TIENDA.test(ruta)) return null;

  const pedir = async () => {
    if (consultando || texto.trim().length < 3) return;
    setConsultando(true);
    setError(null);
    setAviso(null);
    try {
      setRespuesta(await consultarAsistente(texto.trim()));
      setAgregados(new Set());
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setConsultando(false);
    }
  };

  const agregarUno = (s: SugerenciaIa): boolean => {
    const resultado = agregar(aLinea(s));
    if (!resultado.ok) {
      setAviso(resultado.error);
      return false;
    }
    setAgregados((previos) => new Set(previos).add(s.productId));
    return true;
  };

  const agregarTodo = () => {
    if (!respuesta) return;
    setAviso(null);
    let fallos = 0;
    for (const s of respuesta.sugerencias) {
      if (agregados.has(s.productId)) continue;
      if (!agregarUno(s)) fallos++;
    }
    setAviso(
      fallos === 0
        ? 'Listo: todo está en tu carrito.'
        : `Se agregó lo posible; ${fallos} producto(s) no se pudieron agregar.`,
    );
  };

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="fixed right-4 bottom-4 z-50 inline-flex h-12 items-center gap-1 rounded-full bg-primario px-5 font-semibold text-white shadow-lg transition-colors hover:bg-primario-hover"
      >
        <span aria-hidden="true">✨</span> Asistente IA
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Asistente de compras con IA"
      className="fixed inset-x-2 bottom-2 z-50 flex max-h-[85vh] flex-col gap-3 overflow-y-auto [&>*]:shrink-0 rounded-tarjeta border border-borde border-t-[3px] border-t-marca bg-background p-4 shadow-lg sm:right-4 sm:left-auto sm:w-[26rem]"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          <span aria-hidden="true">✨</span> Asistente de compras
        </h2>
        <button
          type="button"
          onClick={() => setAbierto(false)}
          aria-label="Cerrar asistente"
          className="inline-flex h-10 w-10 items-center justify-center rounded-control text-secundario hover:bg-superficie"
        >
          ✕
        </button>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-secundario">¿Qué quieres preparar o comprar?</span>
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={300}
          rows={3}
          placeholder="Quiero preparar ceviche para 4 personas"
          className="rounded-control border border-borde p-2 text-base"
        />
      </label>
      <Boton
        cargando={consultando}
        textoCargando="Pensando…"
        disabled={texto.trim().length < 3}
        onClick={() => void pedir()}
      >
        Pedir sugerencias
      </Boton>

      {error && <Alerta>{error}</Alerta>}
      {aviso && <Alerta tipo="info">{aviso}</Alerta>}

      {respuesta && (
        <div className="flex flex-col gap-3">
          {respuesta.explicacion && <p className="text-sm">{respuesta.explicacion}</p>}
          {respuesta.sugerencias.length === 0 ? (
            <p className="text-sm text-secundario">No encontré productos que sirvan para eso.</p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {respuesta.sugerencias.map((s) => (
                  <li
                    key={s.productId}
                    className="flex items-center justify-between gap-2 rounded-tarjeta border border-borde border-l-[3px] border-l-verde p-2 text-sm"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="font-semibold">{s.nombre}</span>
                      <span className="text-secundario">
                        {s.puestoCodigo} · {formatoPrecio(s.precioCentimos)} ·{' '}
                        {formatoCantidad(s.cantidadMilesimas, s.modoVenta)}
                      </span>
                    </div>
                    <Boton
                      variante="secundario"
                      className="h-10 shrink-0 px-3"
                      disabled={agregados.has(s.productId)}
                      onClick={() => agregarUno(s)}
                    >
                      {agregados.has(s.productId) ? 'Agregado' : 'Agregar al carrito'}
                    </Boton>
                  </li>
                ))}
              </ul>
              <Boton onClick={agregarTodo}>Agregar todo</Boton>
            </>
          )}
        </div>
      )}
    </div>
  );
}
