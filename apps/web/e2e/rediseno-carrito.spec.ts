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
  lineaGuardada,
  precargarCarrito,
  prepararEscenario,
  type EscenarioUi,
} from './pedidos-helpers';

// Spec 011, Fase 4 (US2, T066 y T067): carrito en dos columnas con la cotización del servidor y paso Entrega.
// Corre con el pago de Mercado Pago SIMULADO (`playwright.pagos.config.ts`, API de pruebas en 4100): ahí el pedido
// se crea con el envío (S/ 5.00) y la preferencia que recibe «Mercado Pago» se puede leer en `/__sim/estado`.
// Con `MP_MODO=deshabilitado` el pedido nace sin envío, así que SC-002 solo puede comprobarse en este entorno.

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

async function preferenciasEnviadas() {
  const api = await playwrightRequest.newContext();
  try {
    const r = await api.get(`${API_SIM}/__sim/estado`);
    return (
      (await r.json()) as {
        preferencias: { pedidoId: string; items: { id: string; precioCents: number }[] }[];
      }
    ).preferencias;
  } finally {
    await api.dispose();
  }
}

/** «S/ 12.50» → 1250. Lee lo que muestra la pantalla; no calcula nada. */
const aCentimos = (texto: string | null) =>
  Math.round(Number(/(\d+\.\d{2})/.exec(texto ?? '')![1]) * 100);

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

/** Cliente con sesión y el carrito de siempre: 1 kg de plátano (A, S/ 3.50) y 2 paltas (B, S/ 2.00 c/u). */
async function clienteConCarrito(browser: Browser, e: EscenarioUi): Promise<Page> {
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
  await ingresar(cli, e.cliente.email, CLAVE);
  await cli.waitForURL((url) => !url.pathname.startsWith('/ingresar'), { timeout: 30_000 });
  await cli.goto('/carrito', { waitUntil: 'domcontentloaded' });
  return cli;
}

test.beforeEach(async () => {
  await sim('reiniciar');
});

test('FR-014 una tarjeta por puesto (sin código duplicado), envío y total ANTES de continuar, y la cantidad actualiza la cotización', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await clienteConCarrito(browser, e);

  // Una tarjeta por puesto, con "Puesto <código> · <nombre>" y sin el código repetido entre paréntesis.
  const tarjetas = cli.getByTestId('tarjeta-puesto');
  await expect(tarjetas).toHaveCount(2);
  // Sin nombre comercial distinto del código la tarjeta dice solo "Puesto <código>" (nunca el código repetido).
  const etiqueta = (p: EscenarioUi['a']) =>
    /^Puesto /i.test(p.tienda) || p.tienda.trim().toLowerCase() === p.codigo.toLowerCase()
      ? `Puesto ${p.codigo}`
      : `Puesto ${p.codigo} · ${p.tienda}`;
  await expect(tarjetas.first()).toHaveAccessibleName(etiqueta(e.a));
  await expect(tarjetas.last()).toHaveAccessibleName(etiqueta(e.b));
  for (const p of [e.a, e.b]) {
    await expect(cli.getByText(`(${p.codigo})`)).toHaveCount(0);
    await expect(cli.getByText(`${p.codigo} · Puesto ${p.codigo}`)).toHaveCount(0);
  }
  await expect(cli.getByRole('heading', { name: 'Mi carrito' })).toBeVisible();
  await expect(cli.getByRole('navigation', { name: 'Ruta de navegación' })).toContainText(
    'Catálogo',
  );

  // Subtotal, envío y total ya se ven, sin pasar a Entrega: 7,50 + 5,00 = 12,50.
  await expect(cli.getByTestId('subtotal-puesto').first()).toHaveText('S/ 3.50');
  await expect(cli.getByTestId('subtotal-puesto').last()).toHaveText('S/ 4.00');
  await expect(cli.getByTestId('resumen-productos')).toHaveText('2');
  await expect(cli.getByTestId('resumen-puestos')).toHaveText('2');
  await expect(cli.getByTestId('resumen-subtotal')).toHaveText('S/ 7.50');
  await expect(cli.getByTestId('resumen-envio')).toHaveText('S/ 5.00');
  await expect(cli.getByTestId('resumen-total')).toHaveText('S/ 12.50');
  await cabeEnCelulares(cli, 'Carrito en dos columnas');

  // Sin jerga técnica.
  await expect(cli.getByText(/lo calcula el servidor/i)).toHaveCount(0);
  await expect(cli.getByText(/pago en línea está habilitado/i)).toHaveCount(0);

  // Subir una paltas más recalcula con el servidor y "Continuar" se bloquea mientras tanto.
  await cli.route('**/api/v1/orders/cotizar', async (ruta) => {
    await new Promise((r) => setTimeout(r, 1200));
    await ruta.continue();
  });
  await cli.getByRole('button', { name: `Agregar 1 unidad de ${e.palta.nombre}` }).click();
  await expect(cli.getByRole('button', { name: 'Continuar' })).toBeDisabled();
  await expect(cli.getByTestId('resumen-total')).toHaveText('Calculando…');
  await expect(cli.getByTestId('resumen-subtotal')).toHaveText('S/ 9.50'); // 3,50 + 3 × 2,00
  await expect(cli.getByTestId('resumen-total')).toHaveText('S/ 14.50');
  await expect(cli.getByTestId('subtotal-puesto').last()).toHaveText('S/ 6.00');
  await expect(cli.getByRole('button', { name: 'Continuar' })).toBeEnabled();

  // El botón de pago del paso Entrega lleva el mismo monto.
  await cli.getByRole('button', { name: 'Continuar' }).click();
  await expect(cli.getByRole('heading', { name: 'Entrega' })).toBeVisible();
  await expect(cli.getByTestId('resumen-total')).toHaveText('S/ 14.50');
  await expect(botonPagarEntrega(cli)).toHaveText('Pagar con Mercado Pago · S/ 14.50');
  await expect(cli.getByTestId('telefono-contacto')).toBeVisible();
  await cabeEnCelulares(cli, 'Entrega');
});

test('FR-014 "Vaciar carrito" pide confirmación y un carrito vacío ofrece volver al catálogo', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await clienteConCarrito(browser, e);
  const lineas = () =>
    cli.evaluate(
      () => JSON.parse(window.localStorage.getItem('mercado.carrito.v1')!).lineas.length,
    );

  await cli.getByRole('button', { name: 'Vaciar carrito' }).click();
  const dialogo = cli.getByRole('dialog', { name: '¿Vaciar el carrito?' });
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole('button', { name: 'No, conservar' }).click();
  await expect(dialogo).toBeHidden();
  expect(await lineas()).toBe(2); // cancelar no vacía nada

  await cli.getByRole('button', { name: 'Vaciar carrito' }).click();
  await cli
    .getByRole('dialog', { name: '¿Vaciar el carrito?' })
    .getByRole('button', { name: 'Sí, vaciar' })
    .click();
  await expect(cli.getByText('Tu carrito está vacío')).toBeVisible();
  await expect(cli.getByRole('link', { name: 'Ver el catálogo' })).toHaveAttribute(
    'href',
    '/catalogo',
  );
  expect(await lineas()).toBe(0);
});

test('FR-014 un 409 al crear el pedido vuelve al carrito, marca el producto y no lo vacía', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await clienteConCarrito(browser, e);
  // El stock se agotó entre cotizar y pagar: la API responde 409 al crear.
  await cli.route('**/api/v1/orders', async (ruta) => {
    if (ruta.request().method() !== 'POST') return ruta.continue();
    return ruta.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({
        statusCode: 409,
        code: 'STOCK_INSUFICIENTE',
        message: 'Stock insuficiente',
        details: {
          productos: [
            {
              productId: e.palta.id,
              nombre: e.palta.nombre,
              solicitado: '2.000',
              disponible: '1.000',
            },
          ],
        },
      }),
    });
  });
  await cli.getByRole('button', { name: 'Continuar' }).click();
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  await botonPagarEntrega(cli).click();

  await expect(cli).toHaveURL((url) => url.pathname === '/carrito' && url.search === '');
  const fila = cli.locator(`li[data-producto="${e.palta.id}"]`);
  await expect(fila).toHaveAttribute('data-afectado', 'true');
  await expect(fila.getByText(/Solo hay 1 unidad disponible/)).toBeVisible();
  await expect(cli.locator('li[data-producto]')).toHaveCount(2);
});

test('SC-002 el total del resumen = el del pedido creado = la cotización = el monto de la preferencia de Mercado Pago', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await clienteConCarrito(browser, e);

  // 1) Lo que muestra el carrito (la cotización del servidor).
  await expect(cli.getByTestId('resumen-total')).toHaveText(/^S\/ \d+\.\d{2}$/); // ya no "Calculando…"
  const totalResumen = aCentimos(await cli.getByTestId('resumen-total').textContent());
  expect(totalResumen).toBe(1250);

  // 2) Lo que dice el botón de pago del paso Entrega.
  await cli.getByRole('button', { name: 'Continuar' }).click();
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  const totalBoton = aCentimos(await botonPagarEntrega(cli).textContent());
  expect(totalBoton).toBe(totalResumen);
  await botonPagarEntrega(cli).click();
  await cli.waitForURL(/sandbox\.mercadopago\.com\.pe/);

  // 3) El pedido que se creó (`GET /me/orders/:id`).
  const lista = await e.api.get('/api/v1/me/orders', {
    headers: { Authorization: `Bearer ${e.cliente.token}` },
  });
  const { items } = (await lista.json()) as { items: { id: string }[] };
  expect(items).toHaveLength(1);
  const detalle = await e.api.get(`/api/v1/me/orders/${items[0]!.id}`, {
    headers: { Authorization: `Bearer ${e.cliente.token}` },
  });
  const pedido = (await detalle.json()) as {
    id: string;
    totalCents: number;
    shippingCents: number;
    subtotalCents?: number;
  };
  expect(pedido.totalCents).toBe(totalResumen);
  expect(pedido.shippingCents).toBe(500);

  // 4) La cotización de la API con los mismos ítems.
  const cot = await e.api.post('/api/v1/orders/cotizar', {
    headers: { Authorization: `Bearer ${e.cliente.token}` },
    data: {
      items: [
        { productId: e.platano.id, quantity: '1.000' },
        { productId: e.palta.id, quantity: '2.000' },
      ],
    },
  });
  expect(cot.ok(), await cot.text()).toBe(true);
  expect(((await cot.json()) as { totalCents: number }).totalCents).toBe(totalResumen);

  // 5) El monto de la preferencia enviada a Mercado Pago: un ítem por puesto más el envío.
  const preferencias = await preferenciasEnviadas();
  expect(preferencias).toHaveLength(1);
  expect(preferencias[0]!.pedidoId).toBe(pedido.id);
  const montoPreferencia = preferencias[0]!.items.reduce((suma, i) => suma + i.precioCents, 0);
  expect(montoPreferencia).toBe(totalResumen);
});
