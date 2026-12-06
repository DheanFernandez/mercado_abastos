import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import path from 'node:path';
import { ADMIN, celular, enlaceDelBuzon, unico } from './helpers';

// Ayudas de las pruebas de pedidos (spec 005+006, fase 9). Preparan los datos POR LA API (como lo harían el
// admin, los comerciantes y el cliente) y dejan la pantalla para lo que se quiere probar.

export const CLAVE = 'clave-e2e-pedidos-1';
/** Dirección y referencia de entrega que se escribe al confirmar el pedido (spec 009). */
export const DIRECCION = 'Jr. Los Olivos 123, casa verde';

/** «Pagar con Mercado Pago · S/ X» del paso Entrega del carrito (spec 011): el monto va en el nombre del botón. */
export const botonPagarEntrega = (page: Page) =>
  page.getByRole('button', { name: /^Pagar con Mercado Pago/ });
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';

export interface Sesion {
  token: string;
  email: string;
  id: string;
}

export interface ProductoPrueba {
  id: string;
  nombre: string;
}

export interface PuestoPrueba {
  id: string;
  codigo: string;
  /** Nombre público de la tienda (el que ve el cliente). */
  tienda: string;
  comerciante: Sesion;
}

export interface EscenarioUi {
  api: APIRequestContext;
  cliente: Sesion & { nombre: string };
  a: PuestoPrueba;
  b: PuestoPrueba;
  /** Plátano: puesto A, por kilo, S/ 3.50, stock 10. */
  platano: ProductoPrueba;
  /** Palta: puesto B, por unidad, S/ 2.00, stock 12. */
  palta: ProductoPrueba;
  /** Mango: puesto A, por kilo, S/ 4.00, stock 0,500 (para provocar el 409). */
  mango: ProductoPrueba;
}

type Json = Record<string, unknown>;

async function llamar<T = Json>(
  api: APIRequestContext,
  metodo: 'get' | 'post' | 'put',
  ruta: string,
  token?: string,
  datos?: unknown,
): Promise<T> {
  const respuesta = await api[metodo](`/api/v1${ruta}`, {
    data: datos,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const texto = await respuesta.text();
  expect(respuesta.ok(), `${metodo.toUpperCase()} ${ruta} → ${respuesta.status()} ${texto}`).toBe(
    true,
  );
  return (texto ? JSON.parse(texto) : undefined) as T;
}

export async function iniciarSesionApi(
  api: APIRequestContext,
  email: string,
  password: string,
): Promise<Sesion> {
  const r = await llamar<{ accessToken: string; user: { id: string } }>(
    api,
    'post',
    '/auth/login',
    undefined,
    { email, password },
  );
  return { token: r.accessToken, email, id: r.user.id };
}

/** Comerciante nuevo: el admin lo crea, el buzón local trae su enlace de activación y la API lo activa. */
async function comercianteActivo(
  api: APIRequestContext,
  admin: Sesion,
  nombre: string,
  rol: 'COMERCIANTE' | 'REPARTIDOR' = 'COMERCIANTE',
): Promise<Sesion> {
  const email = `e2e-ped-${unico()}@mail.com`;
  const creado = await llamar<{ id: string }>(api, 'post', '/users', admin.token, {
    name: nombre,
    email,
    phone: celular(),
    role: rol,
  });
  const enlace = await enlaceDelBuzon(email, 'activacion');
  const token = enlace.split('#t=')[1]!;
  const sesion = await llamar<{ accessToken: string }>(api, 'post', '/auth/activate', undefined, {
    token,
    password: CLAVE,
  });
  return { token: sesion.accessToken, email, id: creado.id };
}

async function puestoActivo(
  api: APIRequestContext,
  admin: Sesion,
  etiqueta: string,
  nombre: string,
): Promise<PuestoPrueba> {
  const u = unico();
  const sector = await llamar<{ id: string }>(api, 'post', '/sectors', admin.token, {
    name: `Sector ${etiqueta} ${u}`,
  });
  const codigo = `${etiqueta}${u.slice(-7)}`;
  const puesto = await llamar<{ id: string }>(api, 'post', '/stalls', admin.token, {
    code: codigo,
    sectorId: sector.id,
    number: '1',
  });
  const comerciante = await comercianteActivo(api, admin, nombre);
  await llamar(api, 'put', `/stalls/${puesto.id}/merchant`, admin.token, {
    merchantId: comerciante.id,
  });
  await llamar(api, 'put', `/stalls/${puesto.id}/status`, admin.token, { status: 'ACTIVO' });
  // Nombre público de la tienda, para ubicarla en la portada.
  const publica = await llamar<{ name: string }>(api, 'get', `/marketplace/stores/${puesto.id}`);
  const tienda = publica.name;
  return { id: puesto.id, codigo, tienda, comerciante };
}

async function producto(
  api: APIRequestContext,
  puesto: PuestoPrueba,
  categoryId: string,
  datos: Json,
): Promise<ProductoPrueba> {
  const creado = await llamar<{ id: string; name: string }>(
    api,
    'post',
    `/me/stalls/${puesto.id}/products`,
    puesto.comerciante.token,
    { categoryId, ...datos },
  );
  return { id: creado.id, nombre: creado.name };
}

let adminCache: Sesion | undefined;

/** Repartidor activo (spec 009): lo crea el admin y se activa con el enlace del buzón local. Va después de `prepararEscenario`. */
export async function crearRepartidor(api: APIRequestContext): Promise<Sesion> {
  adminCache ??= await iniciarSesionApi(api, ADMIN.email, ADMIN.password);
  return comercianteActivo(api, adminCache, 'Repartidor e2e', 'REPARTIDOR');
}

/** Dos comerciantes con puesto y productos con stock, y un cliente (todo por la API). */
export async function prepararEscenario(): Promise<EscenarioUi> {
  const api = await playwrightRequest.newContext({ baseURL: WEB });
  // Un solo inicio de sesión del admin por ejecución: la API limita los intentos de login por IP.
  adminCache ??= await iniciarSesionApi(api, ADMIN.email, ADMIN.password);
  const admin = adminCache;
  const u = unico();
  const categoria = await llamar<{ id: string }>(api, 'post', '/categories', admin.token, {
    name: `Frutas pedidos ${u}`,
  });
  const a = await puestoActivo(api, admin, 'A', 'Comerciante Uno e2e');
  const b = await puestoActivo(api, admin, 'B', 'Comerciante Dos e2e');
  const platano = await producto(api, a, categoria.id, {
    name: `Plátano e2e ${u}`,
    saleMode: 'POR_KILO',
    presentation: 'kg',
    priceCents: 350,
    stock: '10.000',
  });
  const mango = await producto(api, a, categoria.id, {
    name: `Mango e2e ${u}`,
    saleMode: 'POR_KILO',
    presentation: 'kg',
    priceCents: 400,
    stock: '0.500',
  });
  const palta = await producto(api, b, categoria.id, {
    name: `Palta e2e ${u}`,
    saleMode: 'POR_UNIDAD',
    presentation: 'unidad',
    priceCents: 200,
    stock: '12',
  });

  const email = `e2e-cli-${u}@mail.com`;
  const nombre = 'Cliente Pedidos e2e';
  const registro = await llamar<{ accessToken: string; user: { id: string } }>(
    api,
    'post',
    '/auth/register',
    undefined,
    { name: nombre, email, phone: celular(), password: CLAVE },
  );
  const cliente = { token: registro.accessToken, email, id: registro.user.id, nombre };
  return { api, cliente, a, b, platano, palta, mango };
}

/** Pedidos del cliente tal como los ve la API (`GET /me/orders`). */
export async function pedidosDelCliente(escenario: EscenarioUi) {
  return llamar<{
    items: { id: string; status: string; totalCents: number; subOrders: { status: string }[] }[];
  }>(escenario.api, 'get', '/me/orders', escenario.cliente.token);
}

/** Línea del carrito guardado (`mercado.carrito.v1`, versión 1 de `@mercado/shared`). */
export interface LineaGuardada {
  productId: string;
  stallId: string;
  stallCode: string;
  stallName: string;
  nombre: string;
  modoVenta: 'POR_KILO' | 'POR_UNIDAD';
  presentacion: string;
  precioCentimos: number;
  cantidadMilesimas: number;
  imagenUrl: null;
}

export function lineaGuardada(
  p: PuestoPrueba,
  prod: ProductoPrueba,
  datos: Pick<LineaGuardada, 'modoVenta' | 'precioCentimos' | 'cantidadMilesimas'>,
): LineaGuardada {
  return {
    productId: prod.id,
    stallId: p.id,
    stallCode: p.codigo,
    stallName: p.tienda,
    nombre: prod.nombre,
    presentacion: datos.modoVenta === 'POR_KILO' ? 'kg' : 'unidad',
    imagenUrl: null,
    ...datos,
  };
}

/** Deja el carrito ya cargado en `localStorage` antes de que la página arranque (solo la primera vez). */
export async function precargarCarrito(page: Page, lineas: LineaGuardada[]) {
  await page.addInitScript(
    (carrito) => {
      try {
        if (!window.sessionStorage.getItem('carrito-sembrado')) {
          window.localStorage.setItem('mercado.carrito.v1', JSON.stringify(carrito));
          window.sessionStorage.setItem('carrito-sembrado', '1');
        }
      } catch {
        // Sin almacenamiento no hay precarga.
      }
    },
    { version: 1, lineas },
  );
}

/** Oculta el indicador de `next dev`, que puede quedar sobre un botón y tapar el toque. */
export async function sinIndicadorDev(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const estilo = document.createElement('style');
      estilo.textContent = 'nextjs-portal { display: none !important; }';
      document.head.append(estilo);
    });
  });
}

/** Con `CAPTURAS=1` guarda una captura a 375 px en docs/evidencias/005-capturas (evidencia, T067). */
export async function captura(page: Page, nombre: string) {
  if (!process.env.CAPTURAS) return;
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({
    path: path.resolve(__dirname, `../../../docs/evidencias/005-capturas/${nombre}.png`),
    fullPage: true,
  });
}

/** Sin desplazamiento horizontal a 360, 375 y 412 px (SC-008). */
export async function cabeEnCelulares(page: Page, pantalla: string) {
  for (const ancho of [360, 375, 412]) {
    await page.setViewportSize({ width: ancho, height: 812 });
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, `${pantalla} a ${ancho} px`).toBeLessThanOrEqual(clientWidth);
  }
  await page.setViewportSize({ width: 375, height: 812 });
}

/** Cuenta los toques (clics) de la página; los reinicia al cargar de nuevo. Se lee con `leerToques`. */
export async function contarToques(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { toques: number };
    w.toques = 0;
    document.addEventListener('click', () => void w.toques++, true);
  });
}

export const leerToques = (page: Page) =>
  page.evaluate(() => (window as unknown as { toques: number }).toques);
