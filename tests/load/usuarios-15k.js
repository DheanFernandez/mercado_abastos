// 15 000 usuarios con llegada escalonada (spec 012/013). SOLO LOCAL.
//   pnpm load:usuarios-15k           1 proceso (reinicia la API con caché)
//   pnpm load:usuarios-15k:cluster   cluster de 4 workers con los ajustes de .env.load
// Variante en 2 minutos: usuarios-15k-rapido.js (reutiliza la sesión y el setup de este archivo).
//
// Modelo ABIERTO (ramping-arrival-rate): cada iteración es UNA sesión de usuario que llega, navega
// 5 páginas con pausas de 2 a 5 s y se va. k6 abre sesiones al ritmo indicado aunque el sistema se
// frene; si no tiene VUs libres para abrir una, la cuenta en `dropped_iterations`.
//
// Cuenta de sesiones (iniciadas = área bajo la curva de llegadas/s):
//   rampa 0→50/s en 30 s     → 30 × 50 / 2 =    750
//   50/s durante 4 min 30 s  → 270 × 50    = 13 500
//   bajada 50→0/s en 31 s    → 31 × 50 / 2 =    775
//                                    total = 15 025 planificadas en 5 min 31 s
// TOPE EXACTO: solo las 15 000 primeras iteraciones (exec.scenario.iterationInTest < 15 000) son sesiones; las
// sobrantes terminan al instante, sin peticiones, y se cuentan en `sesiones_sobrantes`. (Con una bajada de 30 s el
// redondeo de k6 dejaba 14 999: ejecución 2026-12-13 22:28.)
// Simultáneos esperados (ley de Little): 50 llegadas/s × ~15 s por sesión ≈ 750 VUs.
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import { BASE_URL, calentar, get, guardarContraProduccion, json, resumen } from './lib/comun.js';

export const TOTAL_SESIONES = 15000;
const MAX_VUS = 2000;
guardarContraProduccion(MAX_VUS, 331);

const sesionesCompletadas = new Counter('sesiones_completadas');
const sesionesSobrantes = new Counter('sesiones_sobrantes');

/** Umbrales comunes de las pruebas de 15 000 usuarios. */
export const UMBRALES_SESIONES = {
  http_req_failed: ['rate<0.01'],
  'http_req_duration{endpoint:catalogo}': ['p(95)<500', 'p(99)<1500'],
  checks: ['rate>0.99'],
  dropped_iterations: ['count<150'],
  sesiones_completadas: ['count>0'], // para que aparezca siempre en el resumen
  sesiones_sobrantes: ['count>=0'],
};

export const options = {
  discardResponseBodies: true,
  scenarios: {
    usuarios: {
      executor: 'ramping-arrival-rate',
      startRate: 0,
      timeUnit: '1s',
      // 800 ≥ pico medido de 724 VUs: crear VUs durante la prueba descartó 267 sesiones (ejecución 2026-12-13 22:12).
      preAllocatedVUs: 800,
      maxVUs: MAX_VUS,
      stages: [
        { duration: '30s', target: 50 },
        { duration: '4m30s', target: 50 },
        { duration: '31s', target: 0 },
      ],
      // Deja terminar las sesiones que empezaron en los últimos segundos (duran ~15 s).
      gracefulStop: '60s',
    },
  },
  thresholds: UMBRALES_SESIONES,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  setupTimeout: '120s',
};

// discardResponseBodies descarta los cuerpos: en setup se piden como texto para poder leer los ids.
function getTexto(ruta, nombre) {
  return http.get(`${BASE_URL}${ruta}`, { responseType: 'text', tags: { name: nombre } });
}

export function setup() {
  if (!calentar())
    throw new Error(`${BASE_URL}/health no responde: ¿está levantada la API? (pnpm load:env:up)`);
  const categorias = json(getTexto('/api/v1/marketplace/categories', 'setup categorias')) || [];
  const tiendas = json(getTexto('/api/v1/marketplace/stores', 'setup tiendas')) || [];
  const pagina = json(getTexto('/api/v1/marketplace/products?limit=50', 'setup productos')) || {
    items: [],
  };
  if (categorias.length === 0 || tiendas.length === 0 || pagina.items.length === 0) {
    throw new Error('El catálogo está vacío: ejecuta la semilla (pnpm load:env:up).');
  }
  return {
    categorias: categorias.map((c) => c.id),
    tiendas: tiendas.map((t) => t.stallId),
    productos: pagina.items.map((p) => p.id),
    busquedas: ['pla', 'papa', 'cebolla', 'arroz', 'limon', 'tomate', 'queso'],
  };
}

const elegir = (lista) => lista[Math.floor(Math.random() * lista.length)];
const pausa = () => sleep(2 + Math.random() * 3); // 2 a 5 s entre páginas

function ok(res, nombre) {
  return check(res, { [`${nombre}: 200`]: (r) => r.status === 200 });
}

/** Un listado al azar: general, por categoría, búsqueda o productos de una tienda. */
function listado(d) {
  const q = Math.random();
  if (q < 0.25)
    return ok(get('/api/v1/marketplace/products?limit=20', 'GET productos'), 'productos');
  if (q < 0.5)
    return ok(
      get(
        `/api/v1/marketplace/products?limit=20&categoryId=${elegir(d.categorias)}`,
        'GET productos por categoria',
      ),
      'productos por categoria',
    );
  if (q < 0.75)
    return ok(
      get(
        `/api/v1/marketplace/products?limit=20&q=${elegir(d.busquedas)}`,
        'GET productos busqueda',
      ),
      'busqueda',
    );
  return ok(
    get(
      `/api/v1/marketplace/stores/${elegir(d.tiendas)}/products?limit=20`,
      'GET productos de tienda',
    ),
    'productos de tienda',
  );
}

/** Una sesión: categorías → tiendas → listado → detalle → listado, con pausas de 2 a 5 s. Tope: TOTAL_SESIONES. */
export default function (d) {
  if (exec.scenario.iterationInTest >= TOTAL_SESIONES) {
    sesionesSobrantes.add(1);
    return;
  }
  group('sesion', () => {
    ok(get('/api/v1/marketplace/categories', 'GET categorias'), 'categorias');
    pausa();
    ok(get('/api/v1/marketplace/stores', 'GET tiendas'), 'tiendas');
    pausa();
    listado(d);
    pausa();
    ok(
      get(`/api/v1/marketplace/products/${elegir(d.productos)}`, 'GET detalle producto'),
      'detalle',
    );
    pausa();
    listado(d);
  });
  sesionesCompletadas.add(1);
}

export function handleSummary(data) {
  const salida = resumen('usuarios-15k', data);
  if (__ENV.EVIDENCIA_DIR)
    salida[`${__ENV.EVIDENCIA_DIR}/resumen.json`] = JSON.stringify(data, null, 2);
  return salida;
}
