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
  crearRepartidor,
  prepararEscenario,
  type EscenarioUi,
} from './pedidos-helpers';

// Spec 011, Fase 7 (US5, T087): vendedor, repartidor y admin con el nuevo sistema visual, sin cambiar sus flujos.
// Con Mercado Pago SIMULADO (playwright.pagos.config.ts): hacen falta pedidos pagados.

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

async function paginaNueva(browser: Browser, ancho = 375): Promise<Page> {
  const contexto = await browser.newContext({
    viewport: { width: ancho, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  return contexto.newPage();
}

async function entrar(page: Page, email: string, password: string) {
  await ingresar(page, email, password);
  await page.waitForURL((url) => !url.pathname.startsWith('/ingresar'), { timeout: 30_000 });
}

const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

interface PedidoApi {
  id: string;
  code: string;
  subOrders: { id: string; stall: { stallId: string } }[];
}

/** Pedido de los dos puestos creado y pagado (simulado) por la API; con `listo` los dos puestos lo marcan listo. */
async function pedidoPagado(e: EscenarioUi, listo: boolean): Promise<PedidoApi> {
  const r = await e.api.post('/api/v1/orders', {
    headers: { Authorization: `Bearer ${e.cliente.token}`, 'Idempotency-Key': crypto.randomUUID() },
    data: {
      items: [
        { productId: e.platano.id, quantity: '1.000' },
        { productId: e.palta.id, quantity: '2' },
      ],
      address: DIRECCION,
    },
  });
  expect(r.status(), await r.text()).toBe(201);
  const pedido = (await r.json()) as PedidoApi;
  await sim('pago', { pedidoId: pedido.id });
  const v = await e.api.post(`/api/v1/orders/${pedido.id}/verificar-pago`, auth(e.cliente.token));
  expect(((await v.json()) as { pagado: boolean }).pagado).toBe(true);
  if (listo) {
    for (const [puesto, token] of [
      [e.a.id, e.a.comerciante.token],
      [e.b.id, e.b.comerciante.token],
    ] as const) {
      const sub = pedido.subOrders.find((s) => s.stall.stallId === puesto)!;
      const ok = await e.api.post(`/api/v1/me/sub-orders/${sub.id}/ready`, auth(token));
      expect(ok.status(), await ok.text()).toBe(200);
    }
  }
  return pedido;
}

test.beforeEach(async () => {
  await sim('reiniciar');
});

test('FR-020 el comerciante renombra su puesto y el cliente lo ve en el catálogo y el carrito ("Puesto <código>" si coincide con el código)', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const com = await paginaNueva(browser);
  await entrar(com, e.a.comerciante.email, CLAVE);
  await com.goto(`/mi-puesto/${e.a.id}`, { waitUntil: 'domcontentloaded' });
  const nuevo = `Verduras Doña Rosa ${e.a.codigo.slice(-4)}`;
  await com.getByLabel('Nombre comercial del puesto').fill(nuevo);
  await com.getByRole('button', { name: 'Guardar tienda' }).click();
  await expect(com.getByText('Tienda guardada.')).toBeVisible();

  const cli = await paginaNueva(browser);
  await entrar(cli, e.cliente.email, CLAVE);
  // Catálogo: la tarjeta del producto dice "Puesto <código> · <nombre comercial>".
  await cli.goto(`/catalogo?q=${encodeURIComponent(e.platano.nombre)}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(cli.getByTestId('tarjeta-producto').first()).toContainText(
    `Puesto ${e.a.codigo} · ${nuevo}`,
  );
  // Carrito: al agregar toma el nombre vigente y la tarjeta del puesto lo muestra.
  await cli.getByRole('button', { name: `Agregar ${e.platano.nombre} al carrito` }).click();
  await cli.getByTestId('nav-carrito').click();
  await expect(cli.getByRole('region', { name: `Puesto ${e.a.codigo} · ${nuevo}` })).toBeVisible();

  // Con el nombre igual al código se muestra solo "Puesto <código>", sin repetirlo.
  await com.getByLabel('Nombre comercial del puesto').fill(e.a.codigo);
  await com.getByRole('button', { name: 'Guardar tienda' }).click();
  await expect(com.getByText('Tienda guardada.')).toBeVisible();
  await cli.goto(`/catalogo?q=${encodeURIComponent(e.platano.nombre)}`, {
    waitUntil: 'domcontentloaded',
  });
  const tarjeta = cli.getByTestId('tarjeta-producto').first();
  await expect(tarjeta).toContainText(`Puesto ${e.a.codigo}`);
  await expect(tarjeta).not.toContainText(`Puesto ${e.a.codigo} · `);
});

test('FR-020 el admin edita orden e imagen de una categoría y la API pública lo refleja', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const producto = (await (
    await e.api.get(`/api/v1/marketplace/products/${e.platano.id}`)
  ).json()) as { category: { name: string; slug: string } };
  const nombre = producto.category.name;
  const adm = await paginaNueva(browser);
  await entrar(adm, ADMIN.email, ADMIN.password);
  await adm.goto('/admin/categorias', { waitUntil: 'domcontentloaded' });
  const fila = adm.getByRole('listitem').filter({ hasText: nombre });
  await fila.getByRole('button', { name: 'Editar' }).click();
  // Una imagen no permitida se rechaza con un mensaje claro.
  await adm.getByLabel(`Imagen de ${nombre}`).fill('http://sitio.com/foto.jpg');
  await adm.getByRole('button', { name: 'Guardar' }).click();
  await expect(adm.getByText(/ruta \/images\/categorias\/… o una URL https/)).toBeVisible();
  await adm.getByLabel(`Imagen de ${nombre}`).fill('/images/categorias/frutas.jpg');
  await adm.getByLabel(`Orden de ${nombre}`).fill('0');
  await expect(adm.getByRole('img', { name: `Vista previa de ${nombre}` })).toBeVisible();
  await adm.getByRole('button', { name: 'Guardar' }).click();
  await expect(fila.getByTestId('categoria-orden')).toHaveText('Orden 0');

  const publicas = (await (await e.api.get('/api/v1/marketplace/categories')).json()) as {
    slug: string;
    imageUrl: string | null;
    order?: number;
  }[];
  const editada = publicas.find((c) => c.slug === producto.category.slug)!;
  expect(editada.imageUrl).toBe('/images/categorias/frutas.jpg');
});

test('FR-020 el admin busca un pedido por código y lo encuentra; una búsqueda inválida se explica', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const pedido = await pedidoPagado(e, false);
  const adm = await paginaNueva(browser);
  await entrar(adm, ADMIN.email, ADMIN.password);
  await adm.goto('/admin/pedidos', { waitUntil: 'domcontentloaded' });
  await adm.getByLabel('Buscar por código').fill('AB');
  await adm.getByRole('button', { name: 'Buscar' }).click();
  await expect(adm.getByText(/al menos 3 caracteres/)).toBeVisible();
  await adm.getByLabel('Buscar por código').fill(pedido.code.toLowerCase());
  await adm.getByRole('button', { name: 'Buscar' }).click();
  const encontrados = adm.getByTestId('pedido-admin');
  await expect(encontrados).toHaveCount(1);
  await expect(encontrados.getByTestId('pedido-codigo')).toHaveText(pedido.code);
  await adm.getByLabel('Buscar por código').fill('AYM-ZZZZZZ');
  await adm.getByRole('button', { name: 'Buscar' }).click();
  await expect(adm.getByText('No hay pedidos con ese código.')).toBeVisible();
});

test('FR-019 el repartidor opera con botones grandes (≥ 48 px) a 360 px y el pedido se identifica por su código', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const repartidor = await crearRepartidor(e.api);
  const pedido = await pedidoPagado(e, true);
  const rep = await paginaNueva(browser, 360);
  await entrar(rep, repartidor.email, CLAVE);
  await rep.goto('/entregas/disponibles', { waitUntil: 'domcontentloaded' });
  const disponible = rep.getByRole('region', { name: `Pedido ${pedido.code}` });
  const tomar = disponible.getByRole('button', { name: 'Tomar pedido' });
  await expect(tomar).toBeVisible();
  const medida = await tomar.boundingBox();
  expect(medida!.height).toBeGreaterThanOrEqual(48);
  expect(medida!.width).toBeGreaterThan(270); // ancho completo en 360 px
  await tomar.click();
  await rep.waitForURL(/\/entregas$/);
  const mio = rep.getByRole('region', { name: `Pedido ${pedido.code}` });
  for (const boton of await mio.getByRole('button', { name: 'Recogido' }).all()) {
    expect((await boton.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  // Una sola etiqueta por pedido y sin desbordes.
  await expect(mio.getByTestId('etiqueta-estado').first()).toBeVisible();
  const { scrollWidth, clientWidth } = await rep.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});

test('SC-004 el mismo pedido muestra la misma etiqueta de estado al cliente, al comerciante, al repartidor y al admin', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const repartidor = await crearRepartidor(e.api);
  const pedido = await pedidoPagado(e, true);
  // El repartidor lo toma para que también lo vea en "Mis entregas".
  const tomar = await e.api.post(`/api/v1/me/deliveries/${pedido.id}/take`, auth(repartidor.token));
  expect(tomar.ok(), await tomar.text()).toBe(true);

  const cli = await paginaNueva(browser);
  await entrar(cli, e.cliente.email, CLAVE);
  await cli.goto('/pedidos', { waitUntil: 'domcontentloaded' });
  const filaCliente = cli.getByTestId('fila-pedido').filter({ hasText: pedido.code });
  const etiqueta = ((await filaCliente.getByTestId('etiqueta-estado').textContent()) ?? '').trim();
  expect(etiqueta).toBe('Listo para recoger');

  const adm = await paginaNueva(browser);
  await entrar(adm, ADMIN.email, ADMIN.password);
  await adm.goto('/admin/pedidos', { waitUntil: 'domcontentloaded' });
  await adm.getByLabel('Buscar por código').fill(pedido.code);
  await adm.getByRole('button', { name: 'Buscar' }).click();
  await expect(adm.getByTestId('pedido-admin').getByTestId('etiqueta-estado').first()).toHaveText(
    etiqueta,
  );

  const com = await paginaNueva(browser);
  await entrar(com, e.a.comerciante.email, CLAVE);
  await com.goto('/mi-puesto/pedidos', { waitUntil: 'domcontentloaded' });
  await com.getByLabel('Estado').selectOption('LISTO');
  await expect(
    com.getByRole('region', { name: `Subpedido de ${e.a.tienda}` }).getByTestId('etiqueta-estado'),
  ).toHaveText(etiqueta);

  const rep = await paginaNueva(browser);
  await entrar(rep, repartidor.email, CLAVE);
  await rep.goto('/entregas', { waitUntil: 'domcontentloaded' });
  await expect(
    rep
      .getByRole('region', { name: `Pedido ${pedido.code}` })
      .getByTestId('etiqueta-estado')
      .first(),
  ).toHaveText(etiqueta);
});
