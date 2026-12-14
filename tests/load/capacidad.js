// Capacidad de la API (spec 012): escalones de 100, 300, 600, 1 000 y 1 500 req/s contra el catálogo,
// 1 min cada uno. SOLO LOCAL.   pnpm load:capacidad
//
// Cada escalón es un escenario constant-arrival-rate propio (una iteración = UNA petición GET), así el
// resumen trae latencia, errores y peticiones por escalón. Si un escalón supera el 5 % de errores, la
// prueba se aborta (abortOnFail) para no seguir forzando el equipo.
// Capacidad máxima = el escalón más alto que logra ≥ 95 % del ritmo pedido, < 1 % de errores y p95 < 500 ms.
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, calentar, get, guardarContraProduccion, json, resumen } from './lib/comun.js';

// Escalones configurables (-e ESCALONES=500,1000,2000) para medir el cluster por encima de 1 500 req/s.
const ESCALONES = String(__ENV.ESCALONES || '100,300,600,1000,1500')
  .split(/[,\s]+/)
  .map((s) => Number(s.trim()))
  .filter((n) => n > 0);
const DURACION_S = 60;
guardarContraProduccion(2000, ESCALONES.length * DURACION_S);

const scenarios = {};
const thresholds = {};
ESCALONES.forEach((rps, i) => {
  const nombre = `e${rps}`;
  scenarios[nombre] = {
    executor: 'constant-arrival-rate',
    rate: rps,
    timeUnit: '1s',
    duration: `${DURACION_S}s`,
    startTime: `${i * DURACION_S}s`,
    preAllocatedVUs: Math.max(50, Math.ceil(rps / 3)),
    maxVUs: Math.max(200, rps),
    gracefulStop: '5s',
  };
  thresholds[`http_req_failed{scenario:${nombre}}`] = [
    { threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '10s' },
  ];
  thresholds[`http_req_duration{scenario:${nombre}}`] = ['p(95)<500', 'p(99)<1500'];
  thresholds[`http_reqs{scenario:${nombre}}`] = ['count>0'];
  thresholds[`dropped_iterations{scenario:${nombre}}`] = ['count>=0'];
});

export const options = {
  discardResponseBodies: true,
  scenarios,
  thresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  setupTimeout: '120s',
};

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

/** Una petición del catálogo con la misma mezcla que una sesión de usuario. */
export default function (d) {
  const q = Math.random();
  let res;
  if (q < 0.2) res = get('/api/v1/marketplace/categories', 'GET categorias');
  else if (q < 0.4) res = get('/api/v1/marketplace/stores', 'GET tiendas');
  else if (q < 0.5) res = get('/api/v1/marketplace/products?limit=20', 'GET productos');
  else if (q < 0.6)
    res = get(
      `/api/v1/marketplace/products?limit=20&categoryId=${elegir(d.categorias)}`,
      'GET productos por categoria',
    );
  else if (q < 0.7)
    res = get(
      `/api/v1/marketplace/products?limit=20&q=${elegir(d.busquedas)}`,
      'GET productos busqueda',
    );
  else if (q < 0.8)
    res = get(
      `/api/v1/marketplace/stores/${elegir(d.tiendas)}/products?limit=20`,
      'GET productos de tienda',
    );
  else res = get(`/api/v1/marketplace/products/${elegir(d.productos)}`, 'GET detalle producto');
  check(res, { 'catalogo: 200': (r) => r.status === 200 });
}

/** Tabla por escalón, añadida al resumen de texto y guardada en la evidencia. */
function tablaEscalones(data) {
  const m = data.metrics;
  const v = (clave, campo) => m[clave]?.values?.[campo];
  const filas = [];
  let capacidad = 0;
  for (const rps of ESCALONES) {
    const s = `scenario:e${rps}`;
    const n = v(`http_reqs{${s}}`, 'count') ?? 0;
    if (n === 0) {
      filas.push(`${String(rps).padStart(6)} req/s | no se ejecutó (prueba abortada antes)`);
      continue;
    }
    const logrado = n / DURACION_S;
    const err = (v(`http_req_failed{${s}}`, 'rate') ?? 0) * 100;
    const p95 = v(`http_req_duration{${s}}`, 'p(95)') ?? 0;
    const p99 = v(`http_req_duration{${s}}`, 'p(99)') ?? 0;
    const desc = v(`dropped_iterations{${s}}`, 'count') ?? 0;
    const pasa = logrado >= rps * 0.95 && err < 1 && p95 < 500;
    if (pasa) capacidad = rps;
    filas.push(
      `${String(rps).padStart(6)} req/s | logrado ${logrado.toFixed(1).padStart(7)} req/s | ` +
        `p95 ${p95.toFixed(1).padStart(8)} ms | p99 ${p99.toFixed(1).padStart(8)} ms | ` +
        `errores ${err.toFixed(2).padStart(6)} % | descartadas ${String(desc).padStart(6)} | ${pasa ? 'OK' : 'NO'}`,
    );
  }
  return (
    '\n=== Capacidad por escalón (criterio: ≥ 95 % del ritmo, < 1 % errores, p95 < 500 ms) ===\n' +
    filas.join('\n') +
    `\nCAPACIDAD MÁXIMA SOSTENIDA: ${capacidad > 0 ? `${capacidad} req/s` : 'ningún escalón cumplió'}\n`
  );
}

export function handleSummary(data) {
  const salida = resumen('capacidad', data);
  const tabla = tablaEscalones(data);
  salida.stdout += tabla;
  if (__ENV.EVIDENCIA_DIR) {
    salida[`${__ENV.EVIDENCIA_DIR}/resumen.json`] = JSON.stringify(data, null, 2);
    salida[`${__ENV.EVIDENCIA_DIR}/capacidad.txt`] = tabla;
  }
  return salida;
}
