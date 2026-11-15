import { carritoVacio, leerCarrito, serializarCarrito, type Carrito } from '@mercado/shared';

/**
 * Almacén del carrito (FR-007): `localStorage` con la clave versionada y, si el navegador no lo permite
 * (modo privado, datos bloqueados), una copia en memoria que dura mientras la pestaña siga abierta. La
 * lógica del carrito es la de `@mercado/shared`; aquí solo se guarda, se lee y se avisa a quien escucha.
 */
export const CLAVE_CARRITO = 'mercado.carrito.v1';

const VACIO: Carrito = carritoVacio();

let memoria: string | null = null;
let soloMemoria = false;
let ultimoTexto: string | null | undefined;
let ultimoCarrito: Carrito = VACIO;
const oyentes = new Set<() => void>();

function leerTexto(): string | null {
  if (soloMemoria) return memoria;
  try {
    return window.localStorage.getItem(CLAVE_CARRITO);
  } catch {
    soloMemoria = true;
    return memoria;
  }
}

/** El carrito actual. Devuelve el mismo objeto mientras el texto guardado no cambie (lo exige React). */
export function obtenerCarrito(): Carrito {
  const texto = leerTexto();
  if (texto !== ultimoTexto) {
    ultimoTexto = texto;
    ultimoCarrito = leerCarrito(texto);
  }
  return ultimoCarrito;
}

export const carritoDelServidor = (): Carrito => VACIO;

export function guardarCarrito(carrito: Carrito): void {
  const texto = serializarCarrito(carrito);
  memoria = texto;
  if (!soloMemoria) {
    try {
      window.localStorage.setItem(CLAVE_CARRITO, texto);
    } catch {
      soloMemoria = true;
    }
  }
  oyentes.forEach((oyente) => oyente());
}

export function suscribirCarrito(oyente: () => void): () => void {
  oyentes.add(oyente);
  const alCambiarOtraPestana = (e: StorageEvent) => {
    if (e.key === CLAVE_CARRITO || e.key === null) oyente();
  };
  window.addEventListener('storage', alCambiarOtraPestana);
  return () => {
    oyentes.delete(oyente);
    window.removeEventListener('storage', alCambiarOtraPestana);
  };
}

/** `true` si el carrito solo vive en memoria (se perdería al recargar la página). */
export function carritoSoloEnMemoria(): boolean {
  leerTexto();
  return soloMemoria;
}
