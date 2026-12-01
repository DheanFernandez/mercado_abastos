// Carga del catálogo público (GET): ramping 0→50→100 VUs en ~4 min, think time 1 s. SOLO LOCAL.
//   pnpm load:catalogo                      (con la caché del entorno actual)
//   pnpm load:catalogo:con-cache / :sin-cache   (reinician la API con CATALOGO_CACHE=on / off; ver docs/cache.md)
import { group } from 'k6';
import {
  get,
  guardarContraProduccion,
  json,
  ok200,
  pensar,
  resumen,
  umbrales,
  API,
  calentar,
  BASE_URL,
} from './lib/comun.js';

const MAX_VUS = 100;
guardarContraProduccion(MAX_VUS, 240);

export const options = {
  scenarios: {
    catalogo: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 50 },
        { duration: '1m', target: 50 },
        { duration: '1m', target: 100 },
        { duration: '45s', target: 100 },
        { duration: '15s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: umbrales(),
  setupTimeout: '120s',
};

// Descubre ids reales (categorías, tiendas, productos) para que las rutas de detalle y filtro existan.
export function setup() {
  if (!calentar())
    throw new Error(`${BASE_URL}/health no responde: ¿está levantada la API? (pnpm load:env:up)`);
  const categorias = json(get('/api/v1/marketplace/categories', 'setup categorias')) || [];
  const tiendas = json(get('/api/v1/marketplace/stores', 'setup tiendas')) || [];
  const pagina = json(get('/api/v1/marketplace/products?limit=50', 'setup productos')) || {
    items: [],
  };
  if (categorias.length === 0 || pagina.items.length === 0) {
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

export default function (d) {
  group('catalogo', () => {
    ok200(get('/api/v1/marketplace/categories', 'GET categorias'), 'categorias');
    ok200(get('/api/v1/marketplace/stores', 'GET tiendas'), 'tiendas');
    const q = Math.random();
    if (q < 0.4) {
      ok200(get('/api/v1/marketplace/products?limit=20', 'GET productos'), 'productos');
    } else if (q < 0.6) {
      ok200(
        get(
          `/api/v1/marketplace/products?limit=20&categoryId=${elegir(d.categorias)}`,
          'GET productos por categoria',
        ),
        'productos por categoria',
      );
    } else if (q < 0.8) {
      ok200(
        get(
          `/api/v1/marketplace/products?limit=20&q=${elegir(d.busquedas)}`,
          'GET productos busqueda',
        ),
        'busqueda',
      );
    } else {
      ok200(
        get(
          `/api/v1/marketplace/stores/${elegir(d.tiendas)}/products?limit=20`,
          'GET productos de tienda',
        ),
        'productos de tienda',
      );
    }
    ok200(
      get(`/api/v1/marketplace/products/${elegir(d.productos)}`, 'GET detalle producto'),
      'detalle',
    );
  });
  pensar();
}

export function handleSummary(data) {
  return resumen('carga-catalogo', data);
}
