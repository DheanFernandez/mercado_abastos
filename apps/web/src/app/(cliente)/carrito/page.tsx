'use client';

import {
  DIRECCION_MAX,
  DIRECCION_MIN,
  Rol,
  agruparPorPuesto,
  cantidadAMilesimas,
  totalCarrito,
  type ProductoSinStock,
} from '@mercado/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Campo } from '@/components/form/campo';
import { Alerta, Boton, EnlaceBoton, Pantalla } from '@/components/ui/ui';
import { FilaCarrito, type AvisoLinea } from '@/components/pedidos/linea-carrito';
import { useAuth } from '@/lib/auth/use-auth';
import { formatoCantidadTexto, milesimasATexto } from '@/lib/carrito/cantidad';
import { claveDeCarrito, olvidarClave } from '@/lib/carrito/clave';
import { useCarrito } from '@/lib/carrito/use-carrito';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { ApiError, mensajeDeError } from '@/lib/errores';
import { consultarProductosDelCarrito } from '@/lib/marketplace/api';
import { irAMercadoPago } from '@/components/pagos/boton-pagar';
import { iniciarPago } from '@/lib/pagos/api';
import { crearPedido } from '@/lib/pedidos/api';

type Avisos = Record<string, AvisoLinea>;

function productosDe(detalles: Record<string, unknown>): ProductoSinStock[] {
  return Array.isArray(detalles.productos) ? (detalles.productos as ProductoSinStock[]) : [];
}

/**
 * Carrito multivendedor (FR-007, FR-008, FR-010, FR-011): líneas agrupadas por puesto con su subtotal, el total,
 * el refresco de precios y disponibilidad, y la confirmación en dos toques con `Idempotency-Key`.
 */
export default function PaginaCarrito() {
  const router = useRouter();
  const { sesion } = useAuth();
  const { carrito, soloMemoria, cambiar, quitar, vaciar, reemplazar } = useCarrito();

  // Lo que dijo el servidor al refrescar (precio, ya no disponible) y al confirmar (409). Lo segundo manda.
  const [avisosRefresco, setAvisosRefresco] = useState<Avisos>({});
  const [avisosPedido, setAvisosPedido] = useState<Avisos>({});
  const [sinDisponibilidad, setSinDisponibilidad] = useState<string[]>([]);
  const [confirmando, setConfirmando] = useState(false);
  const [direccion, setDireccion] = useState('');
  const [errorDireccion, setErrorDireccion] = useState<string | undefined>();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCantidad, setErrorCantidad] = useState<string | null>(null);
  const [sinRespuesta, setSinRespuesta] = useState(false);
  const enCurso = useRef(false);
  const carritoActual = useRef(carrito);
  useEffect(() => {
    carritoActual.current = carrito;
  });

  const grupos = useMemo(() => agruparPorPuesto(carrito), [carrito]);
  const total = totalCarrito(carrito);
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
    avisosPedido[productId] ?? avisosRefresco[productId];

  /** Cualquier cambio del carrito cierra la confirmación y descarta la clave y los avisos del pedido. */
  const alEditar = (productId: string) => {
    setConfirmando(false);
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

  const abrirConfirmacion = () => {
    setError(null);
    setSinRespuesta(false);
    claveDeCarrito(carrito); // queda guardada: si se recarga la página, el reintento usa la misma
    setConfirmando(true);
  };

  const marcarAfectados = (e: ApiError) => {
    const marcas: Avisos = {};
    for (const p of productosDe(e.detalles)) {
      if (e.codigo === 'STOCK_INSUFICIENTE') {
        const modo = carrito.lineas.find((l) => l.productId === p.productId)?.modoVenta;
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
    setAvisosPedido(marcas);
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
        setConfirmando(false);
        if (e instanceof ApiError && (e.estado === 409 || e.estado === 400)) marcarAfectados(e);
        setError(mensajeDeError(e));
      }
      enCurso.current = false;
      setEnviando(false);
    }
  };

  if (carrito.lineas.length === 0) {
    return (
      <Pantalla titulo="Tu carrito" ancho="max-w-3xl">
        <Alerta tipo="info">Tu carrito está vacío.</Alerta>
        <EnlaceBoton href="/" variante="primario">
          Ver las tiendas
        </EnlaceBoton>
      </Pantalla>
    );
  }

  const hayAfectados = carrito.lineas.some((l) => avisosPedido[l.productId]);
  const bloqueado = sinDisponibilidad.some((id) => carrito.lineas.some((l) => l.productId === id));

  return (
    <Pantalla
      titulo="Tu carrito"
      descripcion="Compras en varios puestos con un solo pedido."
      ancho="max-w-3xl"
    >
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
              <Link href="/pedidos" className="font-medium underline">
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
          confirma de nuevo.
        </Alerta>
      )}
      {grupos.map((grupo) => (
        <section
          key={grupo.stallId}
          aria-label={`Puesto ${grupo.stallName}`}
          className="flex flex-col gap-3"
        >
          <h2 className="flex flex-wrap items-baseline justify-between gap-2 text-lg font-semibold">
            <Link href={`/tienda/${grupo.stallId}`} className="break-words underline">
              {grupo.stallName} ({grupo.stallCode})
            </Link>
            <span className="text-base tabular-nums" data-testid="subtotal-puesto">
              {formatoPrecio(grupo.subtotalCentimos)}
            </span>
          </h2>
          <ul className="flex flex-col gap-3">
            {grupo.lineas.map((linea) => (
              <FilaCarrito
                key={linea.productId}
                linea={linea}
                aviso={avisoDe(linea.productId)}
                alCambiar={(m) => alCambiarCantidad(linea.productId, m)}
                alQuitar={() => alQuitar(linea.productId)}
              />
            ))}
          </ul>
        </section>
      ))}

      <p className="flex justify-between gap-3 border-t border-black/10 pt-4 text-xl font-semibold dark:border-white/15">
        <span>Total</span>
        <span className="tabular-nums" data-testid="total-carrito">
          {formatoPrecio(total)}
        </span>
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        El precio final lo calcula el servidor al confirmar. El repartidor lo lleva a la dirección
        que indiques.
      </p>

      {sesion.estado === 'anonimo' && (
        <div className="flex flex-col gap-2">
          <Alerta tipo="info">
            Para confirmar el pedido necesitas ingresar. Tu carrito se conserva.
          </Alerta>
          <EnlaceBoton href="/ingresar?siguiente=/carrito" variante="primario">
            Ingresar para confirmar
          </EnlaceBoton>
        </div>
      )}
      {sesion.estado === 'cargando' && <Boton disabled>Confirmar pedido</Boton>}
      {sesion.estado === 'autenticado' && sesion.usuario.role !== Rol.CLIENTE && (
        <Alerta tipo="info">
          Solo las cuentas de cliente pueden hacer pedidos. Ingresa con una cuenta de cliente.
        </Alerta>
      )}
      {sesion.estado === 'autenticado' && sesion.usuario.role === Rol.CLIENTE && (
        <div className="flex flex-col gap-3">
          {bloqueado && (
            <Alerta>Quita los productos no disponibles para poder confirmar el pedido.</Alerta>
          )}
          {!confirmando ? (
            <Boton disabled={bloqueado} onClick={abrirConfirmacion}>
              Confirmar pedido
            </Boton>
          ) : (
            <div
              role="group"
              aria-label="Confirmación del pedido"
              className="flex flex-col gap-3 rounded-2xl border border-black/20 p-4 dark:border-white/25"
            >
              <p className="font-medium">
                Vas a pedir en {grupos.length} {grupos.length === 1 ? 'puesto' : 'puestos'} por un
                total de {formatoPrecio(total)}.
              </p>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Si el pago en línea está habilitado, se suma el envío y pasas a pagar todo junto con
                Mercado Pago.
              </p>
              <Campo
                etiqueta="Dirección y referencia"
                autoComplete="street-address"
                maxLength={DIRECCION_MAX}
                value={direccion}
                onChange={(e) => setDireccion(e.target.value)}
                error={errorDireccion}
                ayuda="Calle, número y una referencia para encontrarte."
              />
              <Boton
                cargando={enviando}
                textoCargando="Enviando pedido…"
                onClick={() => void confirmar()}
              >
                Sí, confirmar
              </Boton>
              <Boton
                variante="secundario"
                disabled={enviando}
                onClick={() => setConfirmando(false)}
              >
                Volver al carrito
              </Boton>
            </div>
          )}
        </div>
      )}
    </Pantalla>
  );
}
