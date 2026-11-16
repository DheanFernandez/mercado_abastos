import type { SesionResponse } from '@mercado/shared';
import { ApiError, aApiError } from '../errores';

/**
 * Cliente de la API (T108). Todo va por `/api/v1/*` en el mismo origen. El access token vive solo en
 * memoria; ante un 401 se renueva una vez con la cookie de refresh y se repite la petición. Si la
 * renovación falla, se avisa a `alPerderSesion` (el AuthProvider manda a /ingresar).
 */
const BASE = '/api/v1';

let accessToken: string | null = null;
let alPerderSesion: () => void = () => {};
let renovando: Promise<SesionResponse> | null = null;

export function guardarAccessToken(token: string | null): void {
  accessToken = token;
}
export function registrarPerdidaDeSesion(accion: () => void): void {
  alPerderSesion = accion;
}

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

interface Opciones {
  metodo?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  cuerpo?: unknown;
  /** Por defecto true: envía el Bearer y renueva ante 401. Falso en login, registro, etc. */
  autenticada?: boolean;
  /** Cabeceras propias, p. ej. `Idempotency-Key` al crear un pedido. */
  cabeceras?: Record<string, string>;
  /** Si el servidor no responde en este tiempo se corta la espera (`ApiError` con código `TIEMPO`). */
  tiempoLimiteMs?: number;
}

async function enviar(ruta: string, o: Opciones, token: string | null): Promise<Response> {
  const metodo = o.metodo ?? 'GET';
  // Render Free tarda hasta ~1 min en despertar: solo las lecturas se repiten ante fallos de red o 502/503/504.
  const intentos = metodo === 'GET' ? 4 : 1;
  for (let i = 1; ; i++) {
    try {
      const respuesta = await fetch(`${BASE}${ruta}`, {
        method: metodo,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...(o.cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...o.cabeceras,
        },
        body: o.cuerpo !== undefined ? JSON.stringify(o.cuerpo) : undefined,
        signal: o.tiempoLimiteMs ? AbortSignal.timeout(o.tiempoLimiteMs) : undefined,
      });
      if (i < intentos && [502, 503, 504].includes(respuesta.status)) {
        await dormir(2000 * i);
        continue;
      }
      return respuesta;
    } catch (e) {
      // Cortar la espera no cancela lo que el servidor ya hizo: quien llama debe poder reintentar con la
      // misma `Idempotency-Key` y revisar «Mis pedidos».
      if (e instanceof DOMException && e.name === 'TimeoutError')
        throw new ApiError(0, 'TIEMPO', '');
      if (i >= intentos) throw new ApiError(0, 'RED', '');
      await dormir(2000 * i);
    }
  }
}

function jsonSeguro(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
}

async function leer<T>(respuesta: Response): Promise<T> {
  const texto = await respuesta.text();
  const cuerpo = texto ? jsonSeguro(texto) : undefined;
  if (!respuesta.ok) {
    throw aApiError(respuesta.status, cuerpo, respuesta.headers.get('Retry-After'));
  }
  return cuerpo as T;
}

async function refrescar(): Promise<SesionResponse> {
  for (let intento = 0; ; intento++) {
    try {
      const nueva = await leer<SesionResponse>(
        await enviar('/auth/refresh', { metodo: 'POST' }, null),
      );
      accessToken = nueva.accessToken;
      return nueva;
    } catch (e) {
      // Otra pestaña acaba de rotar la cookie: se reintenta dentro del margen de la API.
      if (e instanceof ApiError && e.codigo === 'REFRESH_ROTADO' && intento < 2) {
        await dormir(1000);
        continue;
      }
      throw e;
    }
  }
}

/** Renueva la sesión con la cookie de refresh. Serializada en la pestaña y entre pestañas. */
export function renovarSesion(): Promise<SesionResponse> {
  renovando ??= (async () => {
    try {
      return typeof navigator !== 'undefined' && navigator.locks
        ? await navigator.locks.request('mercado-refresh', refrescar)
        : await refrescar();
    } finally {
      renovando = null;
    }
  })();
  return renovando;
}

export async function api<T = void>(ruta: string, o: Opciones = {}): Promise<T> {
  const autenticada = o.autenticada ?? true;
  const respuesta = await enviar(ruta, o, autenticada ? accessToken : null);
  if (autenticada && respuesta.status === 401) {
    try {
      await renovarSesion();
    } catch {
      accessToken = null;
      alPerderSesion();
      throw new ApiError(401, 'SESION_INVALIDA', '');
    }
    return leer<T>(await enviar(ruta, o, accessToken));
  }
  return leer<T>(respuesta);
}
