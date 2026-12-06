import { expect, test } from '@playwright/test';
import { ingresar, sinHmr } from './helpers';
import {
  CLAVE,
  botonPagarEntrega,
  lineaGuardada,
  pedidosDelCliente,
  precargarCarrito,
  prepararEscenario,
  sinIndicadorDev,
  DIRECCION,
} from './pedidos-helpers';

// Incidente de producción (spec 005, cierre): «Pagar» (antes «Confirmar pedido») quedó cargando sin respuesta. El front corta la
// espera a los 15 s y la `Idempotency-Key` persiste en `localStorage` ligada al carrito: aunque la respuesta se
// pierda y se recargue la página, el reintento devuelve el MISMO pedido y nunca se crea un segundo.

const CLAVE_CHECKOUT = 'mercado.checkout.clave.v1';

test('respuesta lenta + recarga + reintento crea un solo pedido', async ({ browser }) => {
  const e = await prepararEscenario();
  const contexto = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  await sinHmr(contexto);
  const cli = await contexto.newPage();
  await sinIndicadorDev(cli);
  await precargarCarrito(cli, [
    lineaGuardada(e.a, e.platano, {
      modoVenta: 'POR_KILO',
      precioCentimos: 350,
      cantidadMilesimas: 500,
    }),
    lineaGuardada(e.b, e.palta, {
      modoVenta: 'POR_UNIDAD',
      precioCentimos: 200,
      cantidadMilesimas: 2000,
    }),
  ]);
  await ingresar(cli, e.cliente.email, CLAVE);
  await expect(cli).toHaveURL(/\/perfil$/);

  // La primera petición SÍ llega al servidor (crea el pedido), pero la respuesta tarda más que el límite del front.
  const claves: string[] = [];
  let primera = true;
  await cli.route('**/api/v1/orders', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    claves.push(route.request().headers()['idempotency-key'] ?? '');
    if (!primera) return route.continue();
    primera = false;
    const respuesta = await route.fetch();
    await new Promise((r) => setTimeout(r, 17_000));
    await route.fulfill({ response: respuesta }).catch(() => undefined); // el front ya no espera
  });

  await cli.goto('/carrito', { waitUntil: 'domcontentloaded' });
  await expect(cli.getByTestId('resumen-subtotal')).toHaveText('S/ 5.75');
  await cli.getByRole('button', { name: 'Continuar' }).click();
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  await botonPagarEntrega(cli).click();
  await expect(cli.getByRole('button', { name: 'Enviando pedido…' })).toBeDisabled();

  // A los 15 s el front corta la espera y manda a revisar Mis pedidos; el carrito sigue intacto.
  const aviso = cli.getByRole('alert').filter({ hasText: 'No pudimos confirmar tu pedido.' });
  await expect(aviso).toBeVisible({ timeout: 25_000 });
  await expect(aviso).toContainText('Revisa Mis pedidos antes de reintentar');
  await expect(aviso.getByRole('link', { name: 'Mis pedidos' })).toHaveAttribute(
    'href',
    '/pedidos',
  );
  await expect(botonPagarEntrega(cli)).toBeEnabled();
  const carritoIntacto = await cli.evaluate(
    () => JSON.parse(window.localStorage.getItem('mercado.carrito.v1')!).lineas.length,
  );
  expect(carritoIntacto, 'el carrito sigue intacto').toBe(2);
  expect((await pedidosDelCliente(e)).items, 'el servidor sí creó el pedido').toHaveLength(1);

  // Recarga: el carrito y la clave siguen ahí.
  await cli.reload({ waitUntil: 'domcontentloaded' });
  await expect(cli.getByTestId('resumen-subtotal')).toHaveText('S/ 5.75');
  const guardada = await cli.evaluate((k) => window.localStorage.getItem(k), CLAVE_CHECKOUT);
  expect(JSON.parse(guardada!).id).toBe(claves[0]);

  // Reintento: misma clave, el servidor devuelve el pedido ya creado (200) y no se crea otro.
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  await botonPagarEntrega(cli).click();
  await expect(cli).toHaveURL(/\/pedidos\/[0-9a-f-]{36}$/);
  await expect(cli.getByRole('heading', { name: 'Tu pedido' })).toBeVisible();
  expect(claves).toHaveLength(2);
  expect(claves[1]).toBe(claves[0]);

  const { items } = await pedidosDelCliente(e);
  expect(items, 'un solo pedido').toHaveLength(1);
  expect(items[0]).toMatchObject({ totalCents: 575 });
  expect(cli.url()).toContain(items[0]!.id);

  // Al confirmar se borran el carrito y la clave.
  const restos = await cli.evaluate(
    (k) => ({
      carrito: JSON.parse(window.localStorage.getItem('mercado.carrito.v1')!).lineas.length,
      clave: window.localStorage.getItem(k),
    }),
    CLAVE_CHECKOUT,
  );
  expect(restos).toEqual({ carrito: 0, clave: null });

  await e.api.dispose();
});
