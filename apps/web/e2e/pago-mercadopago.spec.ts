import {
  expect,
  request as playwrightRequest,
  test,
  type Browser,
  type Page,
} from '@playwright/test';
import { ADMIN, ingresar } from './helpers';
import {
  CLAVE,
  botonPagarEntrega,
  cabeEnCelulares,
  lineaGuardada,
  precargarCarrito,
  prepararEscenario,
  type EscenarioUi,
  DIRECCION,
} from './pedidos-helpers';

// Spec 008, Bloque C: el pago con Mercado Pago de punta a punta a 375 px. Mercado Pago está SIMULADO: la API de
// pruebas (`servidor-e2e-pagos`, puerto 4100) usa la pasarela en memoria y la prueba hace de "Mercado Pago" con el
// panel `/__sim/*` (aprobar, rechazar, vencer). El navegador llega hasta la redirección a `sandbox_init_point`
// (interceptada: no sale a internet). Ver playwright.pagos.config.ts.

const API_SIM = process.env.E2E_API_URL ?? 'http://127.0.0.1:4100';

async function sim(ruta: string, cuerpo: Record<string, unknown> = {}) {
  const api = await playwrightRequest.newContext();
  try {
    const r = await api.post(`${API_SIM}/__sim/${ruta}`, { data: cuerpo });
    expect(r.ok(), `/__sim/${ruta} → ${r.status()}`).toBe(true);
    return (await r.json()) as Record<string, unknown>;
  } finally {
    await api.dispose();
  }
}

async function estadoSim() {
  const api = await playwrightRequest.newContext();
  try {
    return (await (await api.get(`${API_SIM}/__sim/estado`)).json()) as {
      preferencias: {
        id: string;
        pedidoId: string;
        items: { id: string; titulo: string; precioCents: number }[];
      }[];
      reembolsos: { montoCents: number; mpPaymentId: string }[];
      llamadasReembolso: number;
    };
  } finally {
    await api.dispose();
  }
}

/** Página en un contexto propio (cada rol con su sesión), a 375 px y con el SDK de Mercado Pago interceptado. */
async function paginaNueva(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  // La redirección a Mercado Pago no sale a internet: se responde una página simulada.
  await contexto.route(/sandbox\.mercadopago\.com\.pe/, (ruta) =>
    ruta.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Mercado Pago</title><h1>Mercado Pago simulado</h1>',
    }),
  );
  return contexto.newPage();
}

async function entrar(page: Page, email: string, password: string) {
  await ingresar(page, email, password);
  await page.waitForURL((url) => !url.pathname.startsWith('/ingresar'), { timeout: 30_000 });
}

/** Crea un pedido del cliente POR LA API (plátano 1 kg de A = 3,50 y 2 paltas de B = 4,00; envío 5,00 → 12,50). */
async function pedirPorApi(e: EscenarioUi) {
  const r = await e.api.post('/api/v1/orders', {
    headers: {
      Authorization: `Bearer ${e.cliente.token}`,
      'Idempotency-Key': crypto.randomUUID(),
    },
    data: {
      items: [
        { productId: e.platano.id, quantity: '1.000' },
        { productId: e.palta.id, quantity: '2' },
      ],
      address: DIRECCION,
    },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as {
    id: string;
    paymentStatus: string;
    totalCents: number;
    shippingCents: number;
    subOrders: { id: string; stall: { stallId: string } }[];
  };
}

async function get<T>(e: EscenarioUi, ruta: string, token: string): Promise<T> {
  const r = await e.api.get(`/api/v1${ruta}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(r.ok(), `${ruta} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

const seccion = (page: Page, tienda: string) =>
  page.getByRole('region', { name: `Subpedido de ${tienda}` });

test.beforeEach(async () => {
  await sim('reiniciar');
});

test('SC-001 carrito con 2 puestos → "Pagar con Mercado Pago" → resultado aprobado → el comerciante prepara → reembolso parcial', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await paginaNueva(browser);
  await precargarCarrito(cli, [
    lineaGuardada(e.a, e.platano, {
      modoVenta: 'POR_KILO',
      precioCentimos: 350,
      cantidadMilesimas: 1000,
    }),
    lineaGuardada(e.b, e.palta, {
      modoVenta: 'POR_UNIDAD',
      precioCentimos: 200,
      cantidadMilesimas: 2000,
    }),
  ]);
  await entrar(cli, e.cliente.email, CLAVE);

  // --- Confirmar: el pedido se crea con el stock reservado y se pasa a pagar UNA vez en Mercado Pago ---
  await cli.goto('/carrito', { waitUntil: 'domcontentloaded' });
  await expect(cli.getByTestId('resumen-subtotal')).toHaveText('S/ 7.50');
  await expect(cli.getByTestId('resumen-total')).toHaveText('S/ 12.50'); // 7,50 + S/ 5.00 de envío
  await cabeEnCelulares(cli, 'Carrito');
  await cli.getByRole('button', { name: 'Continuar' }).click();
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  await expect(botonPagarEntrega(cli)).toHaveText('Pagar con Mercado Pago · S/ 12.50');
  await botonPagarEntrega(cli).click();
  await cli.waitForURL(/sandbox\.mercadopago\.com\.pe/);
  await expect(cli.getByRole('heading', { name: 'Mercado Pago simulado' })).toBeVisible();

  const pedidos = await get<{
    items: { id: string; paymentStatus: string; totalCents: number; shippingCents: number }[];
  }>(e, '/me/orders', e.cliente.token);
  expect(pedidos.items).toHaveLength(1);
  const pedido = pedidos.items[0]!;
  expect(pedido).toMatchObject({
    paymentStatus: 'PENDIENTE_PAGO',
    totalCents: 1250,
    shippingCents: 500,
  });
  // Una sola preferencia: un ítem por puesto más el envío, por el total del pedido.
  const { preferencias } = await estadoSim();
  expect(preferencias).toHaveLength(1);
  expect(preferencias[0]!.items.map((i) => i.precioCents).sort((a, b) => a - b)).toEqual([
    350, 400, 500,
  ]);

  // --- El comerciante NO ve el pedido hasta que se paga (FR-012) ---
  const bandejaAntes = await get<{ items: unknown[] }>(e, '/me/sub-orders', e.a.comerciante.token);
  expect(bandejaAntes.items).toHaveLength(0);

  // --- El cliente vuelve de Mercado Pago SIN parámetros (en local no hay auto_return) y el pago ya se aprobó ---
  await sim('pago', { pedidoId: pedido.id });
  await cli.goto(`/pedidos/${pedido.id}/resultado-pago`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByText('Pago aprobado.')).toBeVisible({ timeout: 40_000 });
  await cabeEnCelulares(cli, 'Resultado del pago');
  await cli.getByRole('link', { name: 'Ver mi pedido' }).click();
  await expect(cli.locator('[data-estado-pago="PAGADO"]').first()).toBeVisible();
  // La pantalla anterior (resultado del pago) queda oculta en el DOM: solo se cuenta lo visible.
  await expect(cli.getByText('Incluye envío').filter({ visible: true })).toHaveCount(1);
  await expect(cli.getByRole('button', { name: 'Pagar con Mercado Pago' })).toHaveCount(0);
  await cabeEnCelulares(cli, 'Detalle del pedido pagado');

  // --- Comerciante A: lo ve pagado y marca LISTO directamente, sin pasar por "Aceptar" ---
  const pa = await paginaNueva(browser);
  await entrar(pa, e.a.comerciante.email, CLAVE);
  await pa.goto('/mi-puesto/pedidos', { waitUntil: 'domcontentloaded' });
  await expect(seccion(pa, e.a.tienda)).toBeVisible();
  await cabeEnCelulares(pa, 'Bandeja del comerciante');
  await seccion(pa, e.a.tienda).getByRole('button', { name: 'Marcar listo' }).click();
  await expect(seccion(pa, e.a.tienda)).toHaveCount(0); // ya no es PENDIENTE
  await pa.getByLabel('Estado').selectOption('LISTO');
  await expect(seccion(pa, e.a.tienda).getByText('Listo')).toBeVisible();

  // --- Comerciante B rechaza su puesto: reembolso parcial por el subtotal exacto (S/ 4.00) ---
  const pb = await paginaNueva(browser);
  await entrar(pb, e.b.comerciante.email, CLAVE);
  await pb.goto('/mi-puesto/pedidos', { waitUntil: 'domcontentloaded' });
  await seccion(pb, e.b.tienda).getByRole('button', { name: 'Rechazar' }).click();
  await pb.getByLabel('Motivo del rechazo').fill('Se acabó la palta de hoy');
  await pb.getByRole('button', { name: 'Confirmar rechazo' }).click();
  await expect(seccion(pb, e.b.tienda)).toHaveCount(0);
  // Pestaña "Historial": el puesto rechazado sigue ahí con su etiqueta "Reembolsado".
  await pb.getByLabel('Estado').selectOption('HISTORIAL');
  await expect(seccion(pb, e.b.tienda)).toBeVisible();
  await expect(seccion(pb, e.b.tienda).getByText('Reembolsado')).toBeVisible();
  await cabeEnCelulares(pb, 'Historial del comerciante');

  const { reembolsos } = await estadoSim();
  expect(reembolsos.map((r) => r.montoCents)).toEqual([400]);

  // --- El cliente ve el reembolso en el detalle de su pedido ---
  await cli.goto(`/pedidos/${pedido.id}`, { waitUntil: 'domcontentloaded' });
  await expect(cli.locator('[data-estado-pago="REEMBOLSADO_PARCIAL"]').first()).toBeVisible();
  const reembolso = cli.getByRole('region', { name: 'Reembolsos' });
  await expect(reembolso).toBeVisible();
  await expect(reembolso.getByText('S/ 4.00')).toBeVisible();
  await expect(reembolso.getByText(/Devuelto/)).toBeVisible();
  await cabeEnCelulares(cli, 'Detalle con reembolso');
});

test('FR-007 pago rechazado → "Reintentar el pago" con la MISMA preferencia → aprobado', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const pedido = await pedirPorApi(e);
  const cli = await paginaNueva(browser);
  await entrar(cli, e.cliente.email, CLAVE);

  await cli.goto(`/pedidos/${pedido.id}`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByTestId('contador-expiracion')).toContainText('para pagar este pedido');
  await cli.getByRole('button', { name: 'Pagar con Mercado Pago' }).click();
  await cli.waitForURL(/sandbox\.mercadopago\.com\.pe/);

  // Mercado Pago rechaza el pago; al volver se ve el rechazo y la opción de reintentar.
  await sim('pago', { pedidoId: pedido.id, status: 'rejected' });
  await cli.goto(`/pedidos/${pedido.id}/resultado-pago`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByText('Pago rechazado.')).toBeVisible({ timeout: 40_000 });
  await cabeEnCelulares(cli, 'Resultado: rechazado');
  await cli.getByRole('button', { name: 'Reintentar el pago' }).click();
  await cli.waitForURL(/sandbox\.mercadopago\.com\.pe/);
  expect((await estadoSim()).preferencias).toHaveLength(1); // no se creó otra preferencia

  await sim('pago', { pedidoId: pedido.id });
  await cli.goto(`/pedidos/${pedido.id}/resultado-pago`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByText('Pago aprobado.')).toBeVisible({ timeout: 40_000 });
});

test('FR-010 pago pendiente: la pantalla de resultado sigue verificando y avisa que está pendiente', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const pedido = await pedirPorApi(e);
  const cli = await paginaNueva(browser);
  await entrar(cli, e.cliente.email, CLAVE);
  await sim('pago', { pedidoId: pedido.id, status: 'in_process' });
  await cli.goto(`/pedidos/${pedido.id}/resultado-pago`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByText(/pendiente de confirmación/)).toBeVisible({ timeout: 40_000 });
  await expect(cli.locator('[data-estado-pago="PENDIENTE_PAGO"]')).toBeVisible();
  // Mientras tanto Mercado Pago aprueba: la siguiente verificación lo recoge sin recargar.
  await sim('pago', { pedidoId: pedido.id });
  await expect(cli.getByText('Pago aprobado.')).toBeVisible({ timeout: 40_000 });
});

test('FR-011 un pedido sin pagar vence: el estado se corrige al consultarlo y el comerciante nunca lo vio', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const pedido = await pedirPorApi(e);
  const cli = await paginaNueva(browser);
  await entrar(cli, e.cliente.email, CLAVE);
  await cli.goto('/pedidos', { waitUntil: 'domcontentloaded' });
  await expect(cli.getByTestId('pago-pendiente')).toBeVisible();
  await expect(cli.getByRole('button', { name: 'Pagar con Mercado Pago' })).toBeVisible();
  await cabeEnCelulares(cli, 'Mis pedidos con pago pendiente');

  // Sin esperar 30 minutos: se vence el pedido en la base del entorno de pruebas.
  await sim('vencer', { pedidoId: pedido.id });
  await cli.goto(`/pedidos/${pedido.id}`, { waitUntil: 'domcontentloaded' });
  await expect(cli.locator('[data-estado-pago="EXPIRADO"]').first()).toBeVisible();
  await expect(cli.getByRole('button', { name: 'Pagar con Mercado Pago' })).toHaveCount(0);

  const bandeja = await get<{ items: unknown[] }>(e, '/me/sub-orders', e.a.comerciante.token);
  expect(bandeja.items).toHaveLength(0);
  // El stock volvió: el plátano tiene otra vez sus 10 kg.
  const producto = await get<{ available: boolean }>(
    e,
    `/marketplace/products/${e.platano.id}`,
    e.cliente.token,
  );
  expect(producto.available).toBe(true);
});

test('FR-022 el cliente cancela un pedido sin pagar con confirmación', async ({ browser }) => {
  const e = await prepararEscenario();
  const pedido = await pedirPorApi(e);
  const cli = await paginaNueva(browser);
  await entrar(cli, e.cliente.email, CLAVE);
  await cli.goto(`/pedidos/${pedido.id}`, { waitUntil: 'domcontentloaded' });
  await cli.getByRole('button', { name: 'Cancelar pedido' }).click();
  await cli.getByRole('button', { name: 'Sí, cancelar el pedido' }).click();
  await expect(cli.locator('[data-estado-pago="EXPIRADO"]').first()).toBeVisible();
  await expect(cli.getByRole('button', { name: 'Pagar con Mercado Pago' })).toHaveCount(0);
  await expect(cli.getByText('Cancelado').first()).toBeVisible();
});

test('FR-016 SC-007 el admin ve el reembolso FALLIDO y lo reintenta con un clic', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const pedido = await pedirPorApi(e);
  await sim('pago', { pedidoId: pedido.id });
  const r = await e.api.post(`/api/v1/orders/${pedido.id}/verificar-pago`, {
    headers: { Authorization: `Bearer ${e.cliente.token}` },
  });
  expect(r.ok()).toBe(true);

  // Mercado Pago falla la primera devolución: el rechazo del comerciante se confirma y el reembolso queda FALLIDO.
  await sim('fallar', { operacion: 'reembolsar', veces: 1 });
  const subB = pedido.subOrders.find((s) => s.stall.stallId === e.b.id)!;
  const rechazo = await e.api.post(`/api/v1/me/sub-orders/${subB.id}/reject`, {
    headers: { Authorization: `Bearer ${e.b.comerciante.token}` },
    data: { reason: 'Se acabó la palta de hoy' },
  });
  expect(rechazo.ok(), await rechazo.text()).toBe(true);

  const admin = await paginaNueva(browser);
  await entrar(admin, ADMIN.email, ADMIN.password);
  await admin.goto('/admin/reembolsos', { waitUntil: 'domcontentloaded' });
  const fila = admin.locator('[data-estado-reembolso="FALLIDO"]').first();
  await expect(fila).toBeVisible();
  await expect(fila).toContainText('S/ 4.00');
  await expect(fila).toContainText('Mercado Pago no respondió');
  await cabeEnCelulares(admin, 'Reembolsos del admin');
  await fila.getByRole('button', { name: 'Reintentar' }).click();
  await expect(admin.getByText('No hay reembolsos pendientes de resolver.')).toBeVisible();
  // El proveedor devolvió el dinero una sola vez (misma clave de idempotencia en el intento y el reintento).
  expect((await estadoSim()).reembolsos.map((x) => x.montoCents)).toEqual([400]);

  // El estado de pago también se ve en la lista de pedidos del admin.
  await admin.goto('/admin/pedidos', { waitUntil: 'domcontentloaded' });
  await expect(admin.locator('[data-estado-pago="REEMBOLSADO_PARCIAL"]').first()).toBeVisible();
  await cabeEnCelulares(admin, 'Pedidos del admin');
});
