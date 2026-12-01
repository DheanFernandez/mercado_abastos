// Utilidades comunes de los scripts k6 (tests/load). k6 no es Node: solo módulos ES y la API de k6.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.4/index.js';

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:4100').replace(/\/+$/, '');
export const API = `${BASE_URL}/api/v1`;

export const esLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(BASE_URL);

// Límites contra servicios con cuota gratuita (Render, Supabase, Upstash): solo humo.
export const MAX_VUS_REMOTO = 3;
export const MAX_SEGUNDOS_REMOTO = 30;

/** Segundos de una duración k6 simple ("30s", "2m", "1h"). */
export function segundos(duracion) {
  const m = /^(\d+)(s|m|h)$/.exec(String(duracion).trim());
  if (!m) throw new Error(`Duración no válida: "${duracion}" (usa 30s, 2m, 1h)`);
  return Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2]];
}

/**
 * Guard de producción: si BASE_URL no es localhost y se piden más de 3 VUs (o más de 30 s), aborta ANTES de
 * enviar una sola petición. Se llama en el contexto de inicialización de cada script.
 */
export function guardarContraProduccion(maxVus, duracionSegundos) {
  if (esLocal) return;
  if (maxVus > MAX_VUS_REMOTO || duracionSegundos > MAX_SEGUNDOS_REMOTO) {
    throw new Error(
      `ABORTADO: BASE_URL=${BASE_URL} no es localhost y se piden ${maxVus} VUs / ${duracionSegundos} s ` +
        `(máximo contra un servidor remoto: ${MAX_VUS_REMOTO} VUs y ${MAX_SEGUNDOS_REMOTO} s). ` +
        'Las pruebas de carga se ejecutan en local (pnpm load:env:up); en producción solo smoke.js.',
    );
  }
}

/** Pausa entre iteraciones. En remoto se espacia para no chocar con el límite por IP (120 peticiones/min). */
export const PENSAR_S = Number(__ENV.THINK_S || (esLocal ? 1 : 4));
export function pensar() {
  sleep(PENSAR_S);
}

// Cuántas respuestas vinieron de Redis (HIT), de PostgreSQL (MISS) o con la caché desactivada (BYPASS).
export const cacheHit = new Counter('x_cache_hit');
export const cacheMiss = new Counter('x_cache_miss');
export const cacheBypass = new Counter('x_cache_bypass');

export function contarCache(res) {
  const x = res.headers['X-Cache'];
  if (x === 'HIT') cacheHit.add(1);
  else if (x === 'MISS') cacheMiss.add(1);
  else if (x === 'BYPASS') cacheBypass.add(1);
}

/** GET etiquetado: `name` agrupa las URL con query y `endpoint: 'catalogo'` alimenta el umbral de p(95). */
export function get(ruta, nombre, extra = {}) {
  const res = http.get(`${BASE_URL}${ruta}`, {
    tags: { name: nombre, endpoint: extra.endpoint ?? 'catalogo' },
    headers: extra.headers,
  });
  contarCache(res);
  return res;
}

export function json(res) {
  try {
    return res.json();
  } catch {
    return null;
  }
}

export function ok200(res, nombre) {
  return check(res, { [`${nombre}: 200`]: (r) => r.status === 200 });
}

/** Espera a que el servidor responda (Render free tarda hasta ~1 min en despertar). No cuenta como fallo. */
export function calentar(maxIntentos = 12) {
  const tolerar = http.expectedStatuses({ min: 200, max: 599 }, 0);
  for (let i = 0; i < maxIntentos; i++) {
    const r = http.get(`${BASE_URL}/health`, {
      timeout: '20s',
      tags: { name: 'warmup' },
      responseCallback: tolerar,
    });
    if (r.status === 200) return true;
    sleep(5);
  }
  return false;
}

/** Umbrales comunes: <1 % de errores y p(95) < 500 ms en el catálogo (en remoto, p95 por red: P95_MS). */
export function umbrales() {
  const p95 = Number(__ENV.P95_MS || (esLocal ? 500 : 1500));
  return {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:catalogo}': [`p(95)<${p95}`],
  };
}

/** handleSummary: texto en consola + tests/load/resultados/<script>[-<LABEL>]-<fecha>.{json,txt}. */
export function resumen(nombreScript, data) {
  const fecha = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const etiqueta = __ENV.LABEL ? `-${__ENV.LABEL}` : '';
  const base = `tests/load/resultados/${nombreScript}${etiqueta}-${fecha}`;
  const texto = textSummary(data, { indent: ' ', enableColors: false });
  const cabecera = `${nombreScript} · BASE_URL=${BASE_URL}${__ENV.LABEL ? ` · LABEL=${__ENV.LABEL}` : ''} · ${fecha}\n\n`;
  return {
    stdout: texto,
    [`${base}.json`]: JSON.stringify(data, null, 2),
    [`${base}.txt`]: cabecera + texto,
  };
}
