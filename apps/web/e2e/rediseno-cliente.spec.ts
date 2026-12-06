import {
  expect,
  request as playwrightRequest,
  test,
  type Browser,
  type Page,
} from '@playwright/test';
import { ingresar } from './helpers';
import {
  CLAVE,
  DIRECCION,
  botonPagarEntrega,
  cabeEnCelulares,
  prepararEscenario,
} from './pedidos-helpers';

// Spec 011, Fase 5 (US3, T074 y T075): el flujo completo del cliente con Mercado Pago SIMULADO (`playwright.pagos.config.ts`):
// inicio → categoría → catálogo ordenado → agregar → carrito (con envío) → entrega → Mercado Pago → ticket con código
// y PIN → Mis pedidos con UNA etiqueta por pedido.

const API_SIM = process.env.E2E_API_URL ?? 'http://127.0.0.1:4100';

async function sim(ruta: string, cuerpo: Record<string, unknown> = {}) {
  const api = await playwrightRequest.newContext();
  try {
    const r = await api.post(`${API_SIM}/__sim/${ruta}`, { data: cuerpo });
    expect(r.ok(), `/__sim/${ruta} → ${r.status()}`).toBe(true);
  } finally {
    await api.dispose();
  }
}

async function paginaNueva(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  await contexto.route(/sandbox\.mercadopago\.com\.pe/, (ruta) =>
    ruta.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Mercado Pago</title><h1>Mercado Pago simulado</h1>',
    }),
  );
  return contexto.newPage();
}

test.beforeEach(async () => {
  await sim('reiniciar');
});

test('SC-003 inicio → categoría → orden → carrito con envío → Mercado Pago → ticket con código y PIN, y Mis pedidos con una sola etiqueta', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await paginaNueva(browser);
  await ingresar(cli, e.cliente.email, CLAVE);
  await cli.waitForURL((url) => !url.pathname.startsWith('/ingresar'), { timeout: 30_000 });

  // La categoría del escenario, tal como la ve el público.
  const producto = (await (
    await e.api.get(`/api/v1/marketplace/products/${e.platano.id}`)
  ).json()) as { category: { name: string; slug: string } };

  // --- Inicio → Catálogo → categoría → orden por precio ---
  const inicio = Date.now();
  await cli.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(
    cli.getByRole('heading', { name: 'Todo el mercado en un solo carrito' }),
  ).toBeVisible();
  await cli.goto(`/catalogo?categoria=${producto.category.slug}`, {
    waitUntil: 'domcontentloaded',
  });
  await cli.getByTestId('ordenar-por').selectOption('precio_asc');
  await expect(cli).toHaveURL((u) => u.searchParams.get('orden') === 'precio_asc');
  const tarjetas = cli.getByTestId('tarjeta-producto');
  await expect(tarjetas).toHaveCount(3);
  // Orden por precio: palta (2,00) < plátano (3,50) < mango (4,00).
  await expect(tarjetas.nth(0)).toContainText(e.palta.nombre);
  await expect(tarjetas.nth(1)).toContainText(e.platano.nombre);

  // --- Agregar de dos puestos ---
  await cli.getByRole('button', { name: `Agregar ${e.palta.nombre} al carrito` }).click();
  await cli.getByRole('button', { name: `Agregar ${e.platano.nombre} al carrito` }).click();
  await expect(cli.getByTestId('carrito-contador')).toHaveText('2');

  // --- Carrito: el envío y el total se ven antes de continuar ---
  await cli.getByTestId('nav-carrito').click(); // navegación del cliente: no renueva la sesión de nuevo
  await expect(cli.getByTestId('tarjeta-puesto')).toHaveCount(2);
  await expect(cli.getByTestId('resumen-envio')).toHaveText('S/ 5.00');
  await expect(cli.getByTestId('resumen-total')).toHaveText(/^S\/ \d+\.\d{2}$/);
  const totalCarrito = (await cli.getByTestId('resumen-total').textContent())!;

  // --- Entrega → Mercado Pago (simulado) ---
  await cli.getByRole('button', { name: 'Continuar' }).click();
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  await expect(botonPagarEntrega(cli)).toContainText(totalCarrito);
  await botonPagarEntrega(cli).click();
  await cli.waitForURL(/sandbox\.mercadopago\.com\.pe/);

  const lista = (await (
    await e.api.get('/api/v1/me/orders', {
      headers: { Authorization: `Bearer ${e.cliente.token}` },
    })
  ).json()) as { items: { id: string; code: string; totalCents: number }[] };
  expect(lista.items).toHaveLength(1);
  const pedido = lista.items[0]!;
  expect(pedido.code).toMatch(/^AYM-[A-Z0-9]{6}$/);

  // --- Vuelve de Mercado Pago con el pago aprobado: ticket con código, total y PIN ---
  await sim('pago', { pedidoId: pedido.id });
  await cli.goto(`/pedidos/${pedido.id}/resultado-pago`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByText('Pago aprobado.')).toBeVisible({ timeout: 40_000 });
  const ticket = cli.locator('[data-ticket]');
  await expect(ticket.getByTestId('ticket-codigo')).toHaveText(pedido.code);
  // El total del ticket es el del pedido y el que se vio en el carrito.
  await expect(ticket.getByTestId('ticket-total')).toHaveText(totalCarrito);
  const centimos = Math.round(Number(/(\d+\.\d{2})/.exec(totalCarrito)![1]) * 100);
  expect(centimos).toBe(pedido.totalCents);
  // El PIN de 4 dígitos está oculto y se puede mostrar y ocultar.
  const pin = ticket.getByTestId('ticket-pin');
  await expect(pin).toHaveText('••••');
  await ticket.getByRole('button', { name: 'Mostrar PIN' }).click();
  await expect(pin).toHaveText(/^[0-9]{4}$/);
  await expect(ticket.getByRole('button', { name: 'Ocultar PIN' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await ticket.getByRole('button', { name: 'Ocultar PIN' }).click();
  await expect(pin).toHaveText('••••');
  // Los puestos preparan el pedido; no hay "Cancelar este puesto" mientras no se pueda... (PENDIENTE pagado sí).
  expect(Date.now() - inicio, 'del inicio al ticket').toBeLessThan(60_000 * 2);
  await cabeEnCelulares(cli, 'Resultado con ticket');
  await expect(ticket.getByTestId('ticket-sandbox')).toBeVisible();

  // --- Detalle: mismo ticket, progreso por puesto y una etiqueta por puesto ---
  await cli.getByRole('link', { name: 'Ver mi pedido' }).click();
  await expect(cli.getByTestId('ticket-codigo')).toHaveText(pedido.code);
  await expect(cli.getByTestId('ticket-total')).toHaveText(totalCarrito);
  await expect(cli.getByRole('region', { name: /Subpedido de/ })).toHaveCount(2);
  await expect(cli.locator('[data-paso="Pagado"][data-hecho="true"]').first()).toBeVisible();
  await expect(cli.getByRole('button', { name: 'Cancelar este puesto' })).toHaveCount(2);
  await cabeEnCelulares(cli, 'Detalle con progreso');

  // --- Mis pedidos: el código y UNA sola etiqueta por pedido ---
  await cli.goto('/pedidos', { waitUntil: 'domcontentloaded' });
  const fila = cli.getByTestId('fila-pedido').filter({ hasText: pedido.code });
  await expect(fila).toHaveCount(1);
  await expect(fila.getByTestId('etiqueta-estado')).toHaveCount(1);
});

test('FR-017 el pedido sin pagar no ofrece cancelar puestos y la impresión del ticket oculta el resto de la pantalla', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await paginaNueva(browser);
  await ingresar(cli, e.cliente.email, CLAVE);
  await cli.waitForURL((url) => !url.pathname.startsWith('/ingresar'), { timeout: 30_000 });
  const r = await e.api.post('/api/v1/orders', {
    headers: { Authorization: `Bearer ${e.cliente.token}`, 'Idempotency-Key': crypto.randomUUID() },
    data: { items: [{ productId: e.platano.id, quantity: '1.000' }], address: DIRECCION },
  });
  expect(r.status(), await r.text()).toBe(201);
  const pedido = (await r.json()) as { id: string };

  // Sin pagar: se cancela el pedido entero, nunca un puesto suelto.
  await cli.goto(`/pedidos/${pedido.id}`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByTestId('ticket-codigo')).toHaveText(/^AYM-/);
  await expect(cli.getByRole('button', { name: 'Cancelar este puesto' })).toHaveCount(0);
  await expect(cli.getByRole('button', { name: 'Cancelar pedido' })).toBeVisible();
  await expect(cli.getByTestId('ticket-pin')).toHaveCount(0);

  // Pagado: aparece el PIN y, al imprimir, solo se ve el ticket.
  await sim('pago', { pedidoId: pedido.id });
  await cli.goto(`/pedidos/${pedido.id}/resultado-pago`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByText('Pago aprobado.')).toBeVisible({ timeout: 40_000 });
  await cli.goto(`/pedidos/${pedido.id}`, { waitUntil: 'domcontentloaded' });
  await expect(cli.getByTestId('ticket-pin')).toBeVisible();
  await cli.emulateMedia({ media: 'print' });
  await expect(cli.getByTestId('ticket-codigo')).toBeVisible();
  // Al imprimir solo queda visible el ticket (las pantallas anteriores quedan ocultas en el DOM: se cuenta lo visible).
  await expect(cli.getByTestId('cabecera').filter({ visible: true })).toHaveCount(0);
  await expect(
    cli.getByRole('link', { name: 'Ver mis pedidos' }).filter({ visible: true }),
  ).toHaveCount(0);
  await expect(
    cli.getByRole('region', { name: /Subpedido de/ }).filter({ visible: true }),
  ).toHaveCount(0);
});
