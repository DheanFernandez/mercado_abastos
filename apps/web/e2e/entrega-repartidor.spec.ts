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
  DIRECCION,
  botonPagarEntrega,
  cabeEnCelulares,
  crearRepartidor,
  lineaGuardada,
  precargarCarrito,
  prepararEscenario,
  type EscenarioUi,
} from './pedidos-helpers';

// Spec 009: camino feliz completo a 375 px, con Mercado Pago SIMULADO (ver playwright.pagos.config.ts). El cliente
// paga, los comerciantes marcan listo, el repartidor toma → recoge en los dos puestos → entrega con el PIN que ve el
// cliente; después el comerciante ve "Recogido · pagado" y el admin ve el resumen. Los datos se preparan por la API;
// lo que se prueba está en pantalla.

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

const cabecera = (token: string, extra: Record<string, string> = {}) => ({
  headers: { Authorization: `Bearer ${token}`, ...extra },
});

/**
 * El cliente confirma su pedido POR LA PANTALLA (plátano 1 kg de A = 3,50 y 2 paltas de B = 4,00; envío 5,00),
 * escribiendo su dirección y referencia; luego se paga (simulado) y los dos comerciantes lo marcan LISTO.
 */
async function pedidoPagadoYListo(e: EscenarioUi, cli: Page) {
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
  await cli.goto('/carrito', { waitUntil: 'domcontentloaded' });
  await cli.getByRole('button', { name: 'Continuar' }).click();
  // La dirección y referencia es obligatoria: sin ella no se confirma.
  await botonPagarEntrega(cli).click();
  await expect(cli.getByText(/Escribe tu dirección y una referencia/)).toBeVisible();
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  await botonPagarEntrega(cli).click();
  await cli.waitForURL(/sandbox\.mercadopago\.com\.pe/);

  const lista = await e.api.get('/api/v1/me/orders', cabecera(e.cliente.token));
  const { items } = (await lista.json()) as { items: { id: string }[] };
  const detalle = await e.api.get(`/api/v1/me/orders/${items[0]!.id}`, cabecera(e.cliente.token));
  const pedido = (await detalle.json()) as {
    id: string;
    code: string;
    subOrders: { id: string; stall: { stallId: string } }[];
  };
  await sim('pago', { pedidoId: pedido.id });
  const pago = await e.api.post(
    `/api/v1/orders/${pedido.id}/verificar-pago`,
    cabecera(e.cliente.token),
  );
  expect(((await pago.json()) as { pagado: boolean }).pagado).toBe(true);
  for (const [puesto, token] of [
    [e.a.id, e.a.comerciante.token],
    [e.b.id, e.b.comerciante.token],
  ] as const) {
    const sub = pedido.subOrders.find((s) => s.stall.stallId === puesto)!;
    const r = await e.api.post(`/api/v1/me/sub-orders/${sub.id}/ready`, cabecera(token));
    expect(r.status(), await r.text()).toBe(200);
  }
  return pedido;
}

test.beforeEach(async () => {
  await sim('reiniciar');
});

test('SC-003 repartidor: toma → recoge en 2 puestos → entrega con el PIN del cliente; el comerciante y el admin lo ven', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const repartidor = await crearRepartidor(e.api);
  const cli = await paginaNueva(browser);
  const pedido = await pedidoPagadoYListo(e, cli);
  const codigo = pedido.code;

  // --- El cliente ve su PIN de 4 dígitos y su dirección en el detalle de su pedido ---
  await cli.goto(`/pedidos/${pedido.id}`, { waitUntil: 'domcontentloaded' });
  // El PIN se ve sin pulsar nada, con su texto para el repartidor; se lee de la PANTALLA, no de la API ni de la BD.
  await expect(cli.getByText('Dale este PIN al repartidor')).toBeVisible();
  await expect(cli.getByTestId('ticket-pin')).toBeVisible();
  const pin = ((await cli.getByTestId('ticket-pin').textContent()) ?? '').trim();
  expect(pin).toMatch(/^[0-9]{4}$/);
  await expect(cli.getByText(`Entrega en: ${DIRECCION}`)).toBeVisible();
  await cabeEnCelulares(cli, 'Detalle con PIN');

  // --- El repartidor ve el pedido disponible (sin datos de pago) y lo toma ---
  const rep = await paginaNueva(browser);
  await entrar(rep, repartidor.email, CLAVE);
  await expect(rep).toHaveURL(/\/entregas$/);
  await rep.goto('/entregas/disponibles', { waitUntil: 'domcontentloaded' });
  const disponible = rep.getByRole('region', { name: `Pedido ${codigo}` });
  await expect(disponible).toBeVisible();
  await expect(disponible.getByText('Ganas S/ 5.00')).toBeVisible();
  await expect(rep.getByText('Mercado Pago')).toHaveCount(0);
  await cabeEnCelulares(rep, 'Pedidos disponibles');
  await disponible.getByRole('button', { name: 'Tomar pedido' }).click();
  await rep.waitForURL(/\/entregas$/);

  // --- Mis entregas: cliente, puestos y monto a pagar a cada uno ---
  const mio = rep.getByRole('region', { name: `Pedido ${codigo}` });
  await expect(mio.getByText('Cliente: Cliente Pedidos e2e')).toBeVisible();
  await expect(mio.getByText(`Dirección: ${DIRECCION}`)).toBeVisible();
  await expect(mio.getByText('Pagar al puesto')).toHaveCount(2);
  await expect(mio.getByText('S/ 3.50')).toBeVisible();
  await expect(mio.getByText('S/ 4.00')).toBeVisible();
  await expect(mio.getByRole('button', { name: 'Entregar' })).toHaveCount(0); // aún falta recoger
  await cabeEnCelulares(rep, 'Mis entregas');

  // --- Recoge en los dos puestos ---
  await mio.getByRole('button', { name: 'Recogido' }).first().click();
  await expect(mio.getByText('Pagado al puesto')).toHaveCount(1);
  await mio.getByRole('button', { name: 'Recogido' }).first().click();
  await expect(mio.getByText('Pagado al puesto')).toHaveCount(2);
  // La etiqueta del pedido sale de estadoVisible, igual que la del cliente: con puestos recogidos es «En camino».
  await expect(mio.getByTestId('etiqueta-estado').first()).toHaveText('En camino');

  // --- Entrega: un PIN incorrecto no entrega; el correcto sí ---
  const malo = pin === '0000' ? '1111' : '0000';
  await mio.getByLabel('PIN del cliente').fill(malo);
  await mio.getByRole('button', { name: 'Entregar' }).click();
  await expect(mio.getByText('PIN incorrecto. Te quedan 4 intentos.')).toBeVisible();
  await mio.getByLabel('PIN del cliente').fill(pin);
  await mio.getByRole('button', { name: 'Entregar' }).click();
  await expect(mio.getByText(/^Entregado /)).toBeVisible();
  await expect(rep.getByTestId('ganancia')).toHaveText('Ganancia: S/ 5.00');
  await cabeEnCelulares(rep, 'Pedido entregado');

  // --- El comerciante ve "Recogido · pagado S/ X" en su historial ---
  const pa = await paginaNueva(browser);
  await entrar(pa, e.a.comerciante.email, CLAVE);
  await pa.goto('/mi-puesto/pedidos', { waitUntil: 'domcontentloaded' });
  await pa.getByLabel('Estado').selectOption('ENTREGADO');
  const sub = pa.getByRole('region', { name: `Subpedido de ${e.a.tienda}` });
  await expect(sub).toBeVisible();
  await expect(sub.getByTestId('recogido-pagado')).toHaveText('Recogido · pagado S/ 3.50');
  await expect(sub.getByRole('button', { name: 'Entregar' })).toHaveCount(0);

  // --- El admin ve lo pagado a cada puesto y la ganancia del repartidor ---
  const adm = await paginaNueva(browser);
  await entrar(adm, ADMIN.email, ADMIN.password);
  await adm.goto('/admin/resumen', { waitUntil: 'domcontentloaded' });
  const puestos = adm.getByRole('region', { name: 'Pagado a cada puesto' });
  await expect(puestos.getByText(e.a.codigo)).toBeVisible();
  await expect(puestos.getByText('S/ 3.50')).toBeVisible();
  await expect(adm.getByRole('region', { name: 'Ganancia por repartidor' })).toContainText(
    'Repartidor e2e',
  );
  await expect(adm.getByTestId('cobrado')).not.toHaveText('S/ 0.00');
  await cabeEnCelulares(adm, 'Resumen del admin');
});
