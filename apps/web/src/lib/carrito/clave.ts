import type { Carrito } from '@mercado/shared';
import { nuevaClave } from './cantidad';

/**
 * `Idempotency-Key` persistente del checkout. Se guarda en `localStorage` ligada al contenido del carrito
 * (su huella): si la página se recarga después de enviar el pedido y sin saber si llegó, el reintento usa la
 * MISMA clave y el servidor devuelve el pedido ya creado en vez de crear otro. Se borra al confirmar el
 * pedido o al cambiar el carrito (otra huella = otra clave).
 */
export const CLAVE_IDEMPOTENCIA = 'mercado.checkout.clave.v1';

interface Guardada {
  id: string;
  firma: string;
}

let enMemoria: Guardada | null = null;

/** Misma huella = mismo pedido. */
export const firmaDeCarrito = (carrito: Carrito): string =>
  carrito.lineas
    .map((l) => `${l.productId}:${l.cantidadMilesimas}`)
    .sort()
    .join('|');

function leer(): Guardada | null {
  try {
    const texto = window.localStorage.getItem(CLAVE_IDEMPOTENCIA);
    if (texto === null) return enMemoria;
    const dato: unknown = JSON.parse(texto);
    if (typeof dato === 'object' && dato !== null) {
      const { id, firma } = dato as Partial<Guardada>;
      if (typeof id === 'string' && typeof firma === 'string') return { id, firma };
    }
    return null;
  } catch {
    return enMemoria;
  }
}

function escribir(valor: Guardada | null): void {
  enMemoria = valor;
  try {
    if (valor) window.localStorage.setItem(CLAVE_IDEMPOTENCIA, JSON.stringify(valor));
    else window.localStorage.removeItem(CLAVE_IDEMPOTENCIA);
  } catch {
    // Sin almacenamiento la clave solo dura mientras la pestaña siga abierta.
  }
}

/** La clave de este carrito: la guardada si es del mismo contenido; si no, una nueva (que se guarda). */
export function claveDeCarrito(carrito: Carrito): string {
  const firma = firmaDeCarrito(carrito);
  const guardada = leer();
  if (guardada && guardada.firma === firma) return guardada.id;
  const nueva = { id: nuevaClave(), firma };
  escribir(nueva);
  return nueva.id;
}

/** Borra la clave: al confirmar el pedido, al cambiar el carrito o tras un rechazo definitivo del servidor. */
export const olvidarClave = (): void => escribir(null);
