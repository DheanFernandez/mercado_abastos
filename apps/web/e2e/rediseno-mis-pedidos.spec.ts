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
  cabeEnCelulares,
  prepararEscenario,
  type EscenarioUi,
} from './pedidos-helpers';

// Spec 011, Fase 6 (US4, T079): Mis pedidos con "En curso" / "Anteriores", UNA etiqueta por fila, cuenta regresiva y
// "Pagar" en la misma fila, búsqueda por código y vacío con enlace. Con Mercado Pago SIMULADO (playwright.pagos.config.ts).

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
  return contexto.newPage();
}

interface PedidoApi {
  id: string;
  code: string;
  subOrders: { id: string }[];
}

async function pedir(e: EscenarioUi, productId: string, cantidad: string): Promise<PedidoApi> {
  const r = await e.api.post('/api/v1/orders', {
    headers: { Authorization: `Bearer ${e.cliente.token}`, 'Idempotency-Key': crypto.randomUUID() },
    data: { items: [{ productId, quantity: cantidad }], address: DIRECCION },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as PedidoApi;
}

test.beforeEach(async () => {
  await sim('reiniciar');
});

test('sin pedidos: estado vacío con enlace al catálogo', async ({ browser }) => {
  const e = await prepararEscenario();
  const cli = await paginaNueva(browser);
  await ingresar(cli, e.cliente.email, CLAVE);
  await cli.waitForURL((url) => !url.pathname.startsWith('/ingresar'), { timeout: 30_000 });
  await cli.goto('/pedidos', { waitUntil: 'domcontentloaded' });
  await expect(cli.getByText('Todavía no hiciste ningún pedido')).toBeVisible();
  await expect(cli.getByRole('link', { name: 'Ver el catálogo' })).toHaveAttribute(
    'href',
    '/catalogo',
  );
});

test('FR-018 "En curso" y "Anteriores", una sola etiqueta por fila, contador y "Pagar" en la fila, y búsqueda por código', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await paginaNueva(browser);
  await ingresar(cli, e.cliente.email, CLAVE);
  await cli.waitForURL((url) => !url.pathname.startsWith('/ingresar'), { timeout: 30_000 });

  const pagado = await pedir(e, e.platano.id, '1.000');
  await sim('pago', { pedidoId: pagado.id });
  await e.api.post(`/api/v1/orders/${pagado.id}/verificar-pago`, {
    headers: { Authorization: `Bearer ${e.cliente.token}` },
  });
  const sinPagar = await pedir(e, e.palta.id, '1');
  const vencido = await pedir(e, e.palta.id, '2');
  await sim('vencer', { pedidoId: vencido.id });
  // Pagado y luego rechazado por el puesto: queda "Reembolsado".
  const reembolsado = await pedir(e, e.platano.id, '0.500');
  await sim('pago', { pedidoId: reembolsado.id });
  await e.api.post(`/api/v1/orders/${reembolsado.id}/verificar-pago`, {
    headers: { Authorization: `Bearer ${e.cliente.token}` },
  });
  const rechazo = await e.api.post(`/api/v1/me/sub-orders/${reembolsado.subOrders[0]!.id}/reject`, {
    headers: { Authorization: `Bearer ${e.a.comerciante.token}` },
    data: { reason: 'Se acabó el plátano de hoy' },
  });
  expect(rechazo.ok(), await rechazo.text()).toBe(true);

  await cli.goto('/pedidos', { waitUntil: 'domcontentloaded' });
  const enCurso = cli.getByRole('region', { name: 'En curso' });
  const anteriores = cli.getByRole('region', { name: 'Anteriores' });
  const fila = (p: PedidoApi) => cli.getByTestId('fila-pedido').filter({ hasText: p.code });

  // Cada fila: el código y exactamente UNA etiqueta.
  for (const p of [pagado, sinPagar, vencido, reembolsado]) {
    await expect(fila(p)).toHaveCount(1);
    await expect(fila(p).getByTestId('etiqueta-estado')).toHaveCount(1);
  }
  await expect(enCurso.getByTestId('fila-pedido').filter({ hasText: pagado.code })).toHaveCount(1);
  await expect(enCurso.getByTestId('fila-pedido').filter({ hasText: sinPagar.code })).toHaveCount(
    1,
  );
  await expect(anteriores.getByTestId('fila-pedido').filter({ hasText: vencido.code })).toHaveCount(
    1,
  );
  await expect(
    anteriores.getByTestId('fila-pedido').filter({ hasText: reembolsado.code }),
  ).toHaveCount(1);
  await expect(fila(pagado).getByTestId('etiqueta-estado')).toHaveText(/Pagado · en preparación/);
  await expect(fila(sinPagar).getByTestId('etiqueta-estado')).toHaveText('Falta pagar');
  await expect(fila(vencido).getByTestId('etiqueta-estado')).toHaveText('Venció sin pagar');
  await expect(fila(reembolsado).getByTestId('etiqueta-estado')).toHaveText('Reembolsado');

  // Sin pagar: cuenta regresiva y "Pagar" en la misma fila; las demás no lo ofrecen.
  await expect(fila(sinPagar).getByTestId('contador-expiracion')).toBeVisible();
  await expect(
    fila(sinPagar).getByRole('button', { name: 'Pagar con Mercado Pago' }),
  ).toBeVisible();
  await expect(fila(pagado).getByRole('button', { name: /Pagar/ })).toHaveCount(0);
  await expect(fila(vencido).getByRole('button', { name: /Pagar/ })).toHaveCount(0);
  await cabeEnCelulares(cli, 'Mis pedidos');

  // Búsqueda por código (con o sin "AYM-", sin importar mayúsculas).
  const buscador = cli.getByLabel('Buscar por código');
  await buscador.fill(pagado.code.slice(4).toLowerCase());
  await expect(cli.getByTestId('fila-pedido')).toHaveCount(1);
  await expect(fila(pagado)).toHaveCount(1);
  await buscador.fill('ZZZZZZ9');
  await expect(cli.getByText(/No encontramos un pedido con ese código/)).toBeVisible();
  await buscador.fill('');

  // El código de la fila es el del detalle.
  await fila(pagado).getByRole('link').click();
  await expect(cli.getByTestId('ticket-codigo')).toHaveText(pagado.code);
});
