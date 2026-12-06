'use client';

import {
  DIRECCION_MAX,
  DIRECCION_MIN,
  Rol,
  agruparPorPuesto,
  cantidadAMilesimas,
  type LineaCarrito,
  type ProductoSinStock,
} from '@mercado/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { IndicadorPasos } from '@/components/carrito/indicador-pasos';
import { LineaItem, type AvisoLinea } from '@/components/carrito/linea-item';
import { ResumenSticky } from '@/components/carrito/resumen-sticky';
import { RutaNavegacion } from '@/components/carrito/ruta-navegacion';
import { TarjetaPuesto } from '@/components/carrito/tarjeta-puesto';
import { Campo } from '@/components/form/campo';
import { irAMercadoPago } from '@/components/pagos/boton-pagar';
import { ModalConfirmar } from '@/components/ui/modal-confirmar';
import { Alerta, Boton, CargandoPagina, EnlaceBoton, EstadoVacio } from '@/components/ui/ui';
import { useAuth } from '@/lib/auth/use-auth';
import { formatoCantidadTexto, milesimasATexto } from '@/lib/carrito/cantidad';
import { claveDeCarrito, olvidarClave } from '@/lib/carrito/clave';
import { useCarrito } from '@/lib/carrito/use-carrito';
import { useCotizacion } from '@/lib/carrito/use-cotizacion';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { ApiError, mensajeDeError } from '@/lib/errores';
import { consultarProductosDelCarrito } from '@/lib/marketplace/api';
import { iniciarPago } from '@/lib/pagos/api';
import { etiquetaPuesto } from '@/lib/nombre-puesto';
import { crearPedido } from '@/lib/pedidos/api';

type Avisos = Record<string, AvisoLinea>;

function productosDe(detalles: Record<string, unknown>): ProductoSinStock[] {
  return Array.isArray(detalles.productos) ? (detalles.productos as ProductoSinStock[]) : [];
}

/** Marca por producto lo que el servidor dijo en un 409/400 (al cotizar o al crear el pedido). */
function avisosDeError(
  codigo: string | null,
  productos: ProductoSinStock[],
  lineas: readonly LineaCarrito[],
): Avisos {
  const marcas: Avisos = {};
  for (const p of productos) {
    if (codigo === 'STOCK_INSUFICIENTE') {
      const modo = lineas.find((l) => l.productId === p.productId)?.modoVenta;
      const hay = cantidadAMilesimas(p.disponible ?? '0') > 0;
      marcas[p.productId] = {
        tipo: 'error',
        texto: !hay
          ? 'Agotado: ya no hay stock de este producto.'
          : `Solo hay ${modo ? formatoCantidadTexto(p.disponible, modo) : p.disponible} disponible. Baja la cantidad o quítalo.`,
      };
    } else {
      marcas[p.productId] = {
        tipo: 'error',
        texto: 'Este producto ya no está disponible. Quítalo para continuar.',
      };
    }
  }
  return marcas;
}

/**
 * Carrito multivendedor en dos pasos (spec 011, US2): 1 Carrito (productos por puesto + resumen con envío y total) y
 * 2 Entrega (dirección y "Pagar con Mercado Pago · S/ X"). Los importes son los de `POST /orders/cotizar`: la
 * pantalla no suma ni calcula totales. Se conserva la confirmación con `Idempotency-Key` (FR-007, FR-008, FR-010).
 */
export default function PaginaCarrito() {
  return (
    <Suspense fallback={<CargandoPagina />}>
      <Carrito />
    </Suspense>
  );
}

function Carrito() {
  const router = useRouter();
  const enEntrega = useSearchParams().get('paso') === 'entrega';
  const { sesion } = useAuth();
  const { carrito, soloMemoria, cambiar, quitar, vaciar, reemplazar } = useCarrito();
  const esCliente = sesion.estado === 'autenticado' && sesion.usuario.role === Rol.CLIENTE;

  // Lo que dijo el servidor al refrescar (precio, ya no disponible) y al confirmar (409). Lo segundo manda.
  const [avisosRefresco, setAvisosRefresco] = useState<Avisos>({});
  const [avisosPedido, setAvisosPedido] = useState<Avisos>({});
  const [sinDisponibilidad, setSinDisponibilidad] = useState<string[]>([]);
  const [direccion, setDireccion] = useState('');
  const [errorDireccion, setErrorDireccion] = useState<string | undefined>();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCantidad, setErrorCantidad] = useState<string | null>(null);
  const [sinRespuesta, setSinRespuesta] = useState(false);
  const [pidiendoVaciar, setPidiendoVaciar] = useState(false);
  const enCurso = useRef(false);
  const carritoActual = useRef(carrito);
  useEffect(() => {
    carritoActual.current = carrito;
  });

  const grupos = useMemo(() => agruparPorPuesto(carrito), [carrito]);
  const items = useMemo(
    () =>
      carrito.lineas.map((l) => ({
        productId: l.productId,
        quantity: milesimasATexto(l.cantidadMilesimas),
      })),
    [carrito],
  );
  const cot = useCotizacion(items, esCliente);
  const avisosCotizacion = useMemo(
    () => avisosDeError(cot.codigoError, cot.productosAfectados, carrito.lineas),
    [cot.codigoError, cot.productosAfectados, carrito.lineas],
  );
  const idsClave = carrito.lineas
    .map((l) => l.productId)
    .sort()
    .join(',');

  // Refresca precio y disponibilidad con el servidor al abrir el carrito y al cambiar sus productos.
  useEffect(() => {
    if (!idsClave) return;
    let vigente = true;
    consultarProductosDelCarrito(idsClave.split(',')).then(
      (vistos) => {
        if (!vigente) return;
        const porId = new Map(vistos.map((p) => [p.id, p]));
        const nuevos: Avisos = {};
        const malos: string[] = [];
        let actual = carritoActual.current;
        for (const linea of actual.lineas) {
          const visto = porId.get(linea.productId);
          if (!visto) {
            nuevos[linea.productId] = {
              tipo: 'error',
              texto: 'Este producto ya no está disponible. Quítalo para continuar.',
            };
            malos.push(linea.productId);
          } else if (!visto.available) {
            nuevos[linea.productId] = {
              tipo: 'error',
              texto: 'Este producto está agotado. Quítalo para continuar.',
            };
            malos.push(linea.productId);
          } else if (visto.priceCents !== linea.precioCentimos) {
            nuevos[linea.productId] = {
              tipo: 'info',
              texto: `El precio cambió de ${formatoPrecio(linea.precioCentimos)} a ${formatoPrecio(visto.priceCents)}.`,
            };
            actual = {
              ...actual,
              lineas: actual.lineas.map((l) =>
                l.productId === linea.productId ? { ...l, precioCentimos: visto.priceCents } : l,
              ),
            };
          }
        }
        if (actual !== carritoActual.current) reemplazar(actual);
        setAvisosRefresco(nuevos);
        setSinDisponibilidad(malos);
      },
      () => {
        // Sin conexión: el carrito se muestra como está; el servidor recalcula todo al confirmar.
      },
    );
    return () => {
      vigente = false;
    };
  }, [idsClave, reemplazar]);

  const avisoDe = (productId: string): AvisoLinea | undefined =>
    avisosPedido[productId] ?? avisosCotizacion[productId] ?? avisosRefresco[productId];

  /** Cualquier cambio del carrito descarta la clave del pedido y los avisos de ese producto. */
  const alEditar = (productId: string) => {
    setError(null);
    setSinRespuesta(false);
    olvidarClave();
    setAvisosPedido((a) => {
      const copia = { ...a };
      delete copia[productId];
      return copia;
    });
  };

  const alCambiarCantidad = (productId: string, milesimas: number) => {
    alEditar(productId);
    const resultado = cambiar(productId, milesimas);
    setErrorCantidad(resultado.ok ? null : resultado.error);
  };

  const alQuitar = (productId: string) => {
    alEditar(productId);
    setErrorCantidad(null);
    quitar(productId);
  };

  const alVaciar = () => {
    setPidiendoVaciar(false);
    setError(null);
    setErrorCantidad(null);
    setSinRespuesta(false);
    setAvisosPedido({});
    olvidarClave();
    vaciar();
  };

  const irAEntrega = () => {
    setError(null);
    setSinRespuesta(false);
    claveDeCarrito(carrito); // queda guardada: si se recarga la página, el reintento usa la misma
    router.push('/carrito?paso=entrega');
  };

  const confirmar = async () => {
    if (enCurso.current) return;
    const address = direccion.trim();
    if ([...address].length < DIRECCION_MIN || [...address].length > DIRECCION_MAX) {
      setErrorDireccion(
        `Escribe tu dirección y una referencia (de ${DIRECCION_MIN} a ${DIRECCION_MAX} caracteres).`,
      );
      return;
    }
    setErrorDireccion(undefined);
    enCurso.current = true;
    setEnviando(true);
    setError(null);
    setSinRespuesta(false);
    // Misma clave mientras el carrito no cambie, incluso tras recargar (la respuesta pudo perderse).
    const clave = claveDeCarrito(carrito);
    try {
      const pedido = await crearPedido(
        {
          items: carrito.lineas.map((l) => ({
            productId: l.productId,
            quantity: milesimasATexto(l.cantidadMilesimas),
          })),
          address,
        },
        clave,
      );
      // 201 (nuevo) o 200 (ya creado con esta clave): el carrito se vacía y se va al pedido.
      vaciar();
      olvidarClave();
      // Spec 008: con el pago habilitado el pedido nace PENDIENTE_PAGO (stock reservado) y se pasa a pagar UNA vez
      // el total (todos los puestos + envío) en Mercado Pago. Si no se pudo abrir, el pedido sigue pagable en su
      // detalle (botón "Pagar" y cuenta regresiva).
      if (pedido.paymentStatus === 'PENDIENTE_PAGO') {
        try {
          irAMercadoPago((await iniciarPago(pedido.id)).urlPago);
          return;
        } catch {
          // se sigue al detalle del pedido
        }
      }
      router.push(`/pedidos/${pedido.id}`);
    } catch (e) {
      if (e instanceof ApiError && (e.codigo === 'RED' || e.codigo === 'TIEMPO')) {
        // Sin respuesta: puede que el pedido sí se haya creado. Se conserva la clave: reintentar devuelve ese
        // mismo pedido en vez de crear otro.
        setSinRespuesta(true);
        setError(
          e.codigo === 'TIEMPO'
            ? 'No pudimos confirmar tu pedido.'
            : 'No hay conexión con el servidor.',
        );
      } else {
        olvidarClave();
        if (e instanceof ApiError && (e.estado === 409 || e.estado === 400)) {
          // Hay productos que ajustar: se vuelve al carrito, donde quedan marcados.
          setAvisosPedido(avisosDeError(e.codigo, productosDe(e.detalles), carrito.lineas));
          router.replace('/carrito');
        }
        setError(mensajeDeError(e));
      }
      enCurso.current = false;
      setEnviando(false);
    }
  };

  const contenedor = 'mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-8 pb-28 lg:pb-8';

  if (carrito.lineas.length === 0) {
    return (
      <main className={contenedor}>
        <RutaNavegacion />
        <h1 className="text-2xl font-extrabold tracking-tight">Mi carrito</h1>
        <EstadoVacio titulo="Tu carrito está vacío">
          <EnlaceBoton href="/catalogo" variante="primario">
            Ver el catálogo
          </EnlaceBoton>
        </EstadoVacio>
      </main>
    );
  }

  const entrega = enEntrega && esCliente;
  const hayAfectados = carrito.lineas.some(
    (l) => avisosPedido[l.productId] ?? avisosCotizacion[l.productId],
  );
  const bloqueado = sinDisponibilidad.some((id) => carrito.lineas.some((l) => l.productId === id));
  const productos = carrito.lineas.length;
  const puestos = grupos.length;
  const total = cot.cotizacion?.totalCents;
  const subtotalDe = (stallId: string): number | null =>
    cot.cotizacion?.stalls.find((s) => s.stall.stallId === stallId)?.subtotalCents ?? null;

  const alertas = (
    <>
      {soloMemoria && (
        <Alerta tipo="info">
          Tu navegador no permite guardar el carrito: se perderá si recargas o cierras la página.
        </Alerta>
      )}
      {error && (
        <Alerta>
          {error}
          {sinRespuesta && (
            <>
              {' '}
              Revisa{' '}
              <Link href="/pedidos" className="font-semibold underline">
                Mis pedidos
              </Link>{' '}
              antes de reintentar. Si el pedido ya se creó, al reintentar verás ese mismo pedido y
              no se duplicará.
            </>
          )}
        </Alerta>
      )}
      {errorCantidad && <Alerta>{errorCantidad}</Alerta>}
      {hayAfectados && (
        <Alerta tipo="info">
          Marcamos los productos afectados. Tu carrito no se vació: ajusta o quita lo marcado y
          continúa.
        </Alerta>
      )}
    </>
  );

  const accionesCarrito = (() => {
    const seguir = (
      <EnlaceBoton href="/catalogo" variante="secundario">
        Seguir comprando
      </EnlaceBoton>
    );
    if (sesion.estado === 'anonimo') {
      return (
        <>
          <Alerta tipo="info">
            Ingresa para ver el envío y el total y para pagar. Tu carrito se conserva.
          </Alerta>
          <EnlaceBoton href="/ingresar?siguiente=/carrito" variante="primario">
            Ingresar para continuar
          </EnlaceBoton>
          {seguir}
        </>
      );
    }
    if (sesion.estado === 'cargando') {
      return (
        <>
          <Boton disabled>Continuar</Boton>
          {seguir}
        </>
      );
    }
    if (!esCliente) {
      return (
        <>
          <Alerta tipo="info">
            Solo las cuentas de cliente pueden hacer pedidos. Ingresa con una cuenta de cliente.
          </Alerta>
          {seguir}
        </>
      );
    }
    return (
      <>
        {bloqueado && (
          <Alerta>Quita los productos no disponibles para poder continuar con tu pedido.</Alerta>
        )}
        <Boton disabled={bloqueado || cot.estado !== 'ok'} onClick={irAEntrega}>
          Continuar
        </Boton>
        {seguir}
      </>
    );
  })();

  const accionesEntrega = (
    <>
      <Boton
        cargando={enviando}
        textoCargando="Enviando pedido…"
        disabled={cot.estado !== 'ok'}
        onClick={() => void confirmar()}
      >
        {total === undefined
          ? 'Pagar con Mercado Pago'
          : `Pagar con Mercado Pago · ${formatoPrecio(total)}`}
      </Boton>
      <Boton variante="secundario" disabled={enviando} onClick={() => router.push('/carrito')}>
        Volver al carrito
      </Boton>
    </>
  );

  return (
    <main className={contenedor}>
      <RutaNavegacion />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">
          {entrega ? 'Entrega' : 'Mi carrito'}
        </h1>
        {!entrega && (
          <Boton
            variante="secundario"
            className="h-9 text-sm"
            onClick={() => setPidiendoVaciar(true)}
          >
            Vaciar carrito
          </Boton>
        )}
      </header>
      <IndicadorPasos paso={entrega ? 'entrega' : 'carrito'} />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          {alertas}
          {entrega ? (
            <>
              <section
                aria-label="Datos de entrega"
                className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-background p-4 shadow-sm"
              >
                <h2 className="text-lg font-extrabold">¿Dónde te lo llevamos?</h2>
                <Campo
                  etiqueta="Dirección y referencia"
                  autoComplete="street-address"
                  maxLength={DIRECCION_MAX}
                  value={direccion}
                  onChange={(e) => setDireccion(e.target.value)}
                  error={errorDireccion}
                  ayuda="Calle, número y una referencia para encontrarte."
                />
                {sesion.estado === 'autenticado' && sesion.usuario.phone && (
                  <p className="text-sm">
                    <span className="text-secundario">Teléfono de contacto: </span>
                    <span className="font-semibold" data-testid="telefono-contacto">
                      {sesion.usuario.phone}
                    </span>
                  </p>
                )}
              </section>
              <section
                aria-label="Tu pedido por puesto"
                className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-background p-4 shadow-sm"
              >
                <h2 className="text-lg font-extrabold">Tu pedido</h2>
                <ul className="flex flex-col gap-1 text-sm">
                  {grupos.map((g) => (
                    <li key={g.stallId} className="flex justify-between gap-3">
                      <span className="min-w-0 break-words">
                        {etiquetaPuesto({ code: g.stallCode, name: g.stallName })} ·{' '}
                        {g.lineas.length} {g.lineas.length === 1 ? 'producto' : 'productos'}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {subtotalDe(g.stallId) === null
                          ? '…'
                          : formatoPrecio(subtotalDe(g.stallId)!)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : (
            grupos.map((grupo) => (
              <TarjetaPuesto
                key={grupo.stallId}
                puesto={{ stallId: grupo.stallId, code: grupo.stallCode, name: grupo.stallName }}
                cantidadProductos={grupo.lineas.length}
                subtotalCentimos={subtotalDe(grupo.stallId)}
              >
                {grupo.lineas.map((linea) => (
                  <LineaItem
                    key={linea.productId}
                    linea={linea}
                    aviso={avisoDe(linea.productId)}
                    alCambiar={(m) => alCambiarCantidad(linea.productId, m)}
                    alQuitar={() => alQuitar(linea.productId)}
                  />
                ))}
              </TarjetaPuesto>
            ))
          )}
        </div>

        <ResumenSticky
          estado={cot.estado}
          cotizacion={cot.cotizacion}
          productos={productos}
          puestos={puestos}
          mensajeError={cot.mensajeError}
          alReintentar={
            cot.codigoError === 'RED' || cot.codigoError === 'TIEMPO' ? cot.reintentar : undefined
          }
          nota={
            entrega
              ? 'Pagas todo junto en Mercado Pago. El repartidor compra en cada puesto y te lleva el pedido.'
              : 'El envío se suma al total y se paga junto con tus productos.'
          }
          acciones={entrega ? accionesEntrega : accionesCarrito}
        />
      </div>

      <div
        data-testid="barra-total"
        className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-borde bg-background px-4 py-3 shadow-lg lg:hidden"
      >
        <span className="font-extrabold">
          Total{' '}
          <span className="tabular-nums">
            {cot.estado === 'calculando' ? (
              <span className="font-medium text-secundario">Calculando…</span>
            ) : total === undefined ? (
              '—'
            ) : (
              formatoPrecio(total)
            )}
          </span>
        </span>
        <a href="#resumen-pedido" className="text-sm font-semibold text-primario underline">
          Ver resumen
        </a>
      </div>

      <ModalConfirmar
        abierto={pidiendoVaciar}
        titulo="¿Vaciar el carrito?"
        peligro
        textoConfirmar="Sí, vaciar"
        textoCancelar="No, conservar"
        onConfirmar={alVaciar}
        onCancelar={() => setPidiendoVaciar(false)}
      >
        Se quitarán todos los productos de tu carrito.
      </ModalConfirmar>
    </main>
  );
}
