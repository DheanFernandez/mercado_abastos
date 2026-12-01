// Smoke: salud + catálogo con pocos VUs. ÚNICO script permitido contra producción:
//   pnpm load:smoke        → local (http://localhost:4100), 1 VU, 30 s
//   pnpm load:smoke:prod   → https://api.ayacuchomarket.com, 1 VU, 30 s (máximo 3 VUs / 30 s)
import {
  BASE_URL,
  API,
  calentar,
  get,
  guardarContraProduccion,
  json,
  ok200,
  pensar,
  resumen,
  segundos,
  umbrales,
  esLocal,
} from './lib/comun.js';

const VUS = Number(__ENV.VUS || 1);
const DURACION = __ENV.DURATION || '30s';
guardarContraProduccion(VUS, segundos(DURACION));

export const options = {
  scenarios: { smoke: { executor: 'constant-vus', vus: VUS, duration: DURACION } },
  thresholds: umbrales(),
  setupTimeout: '120s',
};

export function setup() {
  if (!calentar())
    throw new Error(`${BASE_URL}/health no responde: ¿está levantada la API? (pnpm load:env:up)`);
}

export default function () {
  ok200(get('/health', 'GET /health', { endpoint: 'health' }), 'health');
  ok200(get('/health/ready', 'GET /health/ready', { endpoint: 'health' }), 'health/ready');
  const cats = get('/api/v1/marketplace/categories', 'GET categorias');
  ok200(cats, 'categorias');
  const prods = get('/api/v1/marketplace/products?limit=20', 'GET productos');
  ok200(prods, 'productos');
  const cuerpo = json(prods);
  if (esLocal && cuerpo && cuerpo.items && cuerpo.items.length === 0) {
    console.warn('El catálogo está vacío: ¿se ejecutó la semilla (pnpm load:env:up)?');
  }
  pensar();
}

export function handleSummary(data) {
  return resumen('smoke', data);
}
