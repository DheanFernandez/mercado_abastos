// Flujo del cliente (SIN pagos ni pedidos): login + catálogo + "agregar al carrito". 20 VUs. SOLO LOCAL.
// El carrito vive en el navegador; lo único que toca la API al agregar es `products/lookup`
// (precio y disponibilidad vigentes), que es lo que hace este script. Credenciales: K6_EMAIL / K6_PASSWORD.
import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';
import {
  BASE_URL,
  calentar,
  get,
  guardarContraProduccion,
  json,
  ok200,
  pensar,
  resumen,
  umbrales,
} from './lib/comun.js';

const VUS = Number(__ENV.VUS || 20);
guardarContraProduccion(VUS, 120);

const EMAIL = __ENV.K6_EMAIL;
const PASSWORD = __ENV.K6_PASSWORD;
if (!EMAIL || !PASSWORD) {
  throw new Error(
    'Define K6_EMAIL y K6_PASSWORD (k6 run -e K6_EMAIL=... -e K6_PASSWORD=...; pnpm load:flujo los toma de .env.load).',
  );
}

const tiempoLogin = new Trend('login_duracion', true);

export const options = {
  scenarios: {
    flujo: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: VUS },
        { duration: '1m30s', target: VUS },
        { duration: '10s', target: 0 },
      ],
    },
  },
  thresholds: {
    ...umbrales(),
    login_duracion: ['p(95)<1500'], // argon2id es costoso a propósito
  },
  setupTimeout: '120s',
};

export function setup() {
  if (!calentar())
    throw new Error(`${BASE_URL}/health no responde: ¿está levantada la API? (pnpm load:env:up)`);
  const pagina = json(get('/api/v1/marketplace/products?limit=50', 'setup productos')) || {
    items: [],
  };
  if (pagina.items.length === 0)
    throw new Error('El catálogo está vacío: ejecuta la semilla (pnpm load:env:up).');
  return { productos: pagina.items.map((p) => p.id) };
}

// Una sesión por VU (el access token dura 15 min): el login no se repite en cada iteración.
let token = null;

function iniciarSesion() {
  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { name: 'POST login', endpoint: 'login' },
    },
  );
  tiempoLogin.add(res.timings.duration);
  const ok = check(res, { 'login: 200': (r) => r.status === 200 });
  token = ok ? json(res).accessToken : null;
}

const elegir = (lista) => lista[Math.floor(Math.random() * lista.length)];

export default function (d) {
  if (!token) iniciarSesion();
  if (!token) return pensar();
  const auth = { headers: { Authorization: `Bearer ${token}` } };

  const yo = http.get(`${BASE_URL}/api/v1/me`, {
    ...auth,
    tags: { name: 'GET me', endpoint: 'sesion' },
  });
  if (yo.status === 401) token = null; // venció: se renueva en la siguiente iteración
  check(yo, { 'me: 200': (r) => r.status === 200 });

  ok200(get('/api/v1/marketplace/categories', 'GET categorias'), 'categorias');
  ok200(get('/api/v1/marketplace/products?limit=20', 'GET productos'), 'productos');
  ok200(
    get(`/api/v1/marketplace/products/${elegir(d.productos)}`, 'GET detalle producto'),
    'detalle',
  );

  // "Agregar al carrito": la web consulta precio y disponibilidad vigentes de los productos del carrito.
  const ids = [elegir(d.productos), elegir(d.productos), elegir(d.productos)].join(',');
  const carrito = get(`/api/v1/marketplace/products/lookup?ids=${ids}`, 'GET lookup carrito');
  check(carrito, {
    'carrito: 200 y con productos': (r) =>
      r.status === 200 && Array.isArray(json(r)) && json(r).length > 0,
  });
  pensar();
}

export function handleSummary(data) {
  return resumen('flujo-cliente', data);
}
