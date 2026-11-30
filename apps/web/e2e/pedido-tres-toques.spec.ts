import { expect, test } from '@playwright/test';
import { ingresar, sinHmr } from './helpers';
import {
  CLAVE,
  lineaGuardada,
  pedidosDelCliente,
  precargarCarrito,
  prepararEscenario,
  sinIndicadorDev,
  DIRECCION,
} from './pedidos-helpers';

// Spec 005+006, fase 9 (T068a, SC-001): con la sesión iniciada y el carrito cargado, el pedido se confirma con
// como máximo 3 toques y sin escribir ningún dato. Si el diseño de la pantalla exigiera más, se corrige la
// pantalla, no esta prueba.

test('SC-001 pedido en 3 toques desde el carrito', async ({ browser }) => {
  const e = await prepararEscenario();
  const contexto = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  await sinHmr(contexto);
  const page = await contexto.newPage();
  await sinIndicadorDev(page);

  // Carrito con productos de 2 puestos, precargado con la versión vigente de `localStorage`.
  await precargarCarrito(page, [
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
  await ingresar(page, e.cliente.email, CLAVE);
  await expect(page).toHaveURL(/\/perfil$/);

  // El contador de toques empieza al abrir el carrito (la página no se vuelve a cargar hasta el final).
  await page.addInitScript(() => {
    (window as unknown as { toques: number }).toques = 0;
    document.addEventListener(
      'click',
      () => {
        (window as unknown as { toques: number }).toques++;
      },
      true,
    );
  });
  await page.goto('/carrito', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('total-carrito')).toHaveText('S/ 5.75'); // 1,75 + 4,00

  // Toque 1 → toque 2 → se ve el pedido (sin tocar nada más ni escribir datos).
  await page.getByRole('button', { name: 'Confirmar pedido' }).click();
  await page.getByLabel('Dirección y referencia').fill(DIRECCION);
  await page.getByRole('button', { name: 'Sí, confirmar' }).click();
  await expect(page).toHaveURL(/\/pedidos\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Tu pedido' })).toBeVisible();
  await expect(page.getByText('S/ 5.75').first()).toBeVisible();

  const toques = await page.evaluate(() => (window as unknown as { toques: number }).toques);
  expect(toques, 'toques desde el carrito hasta ver el pedido').toBeLessThanOrEqual(3);

  // El pedido existe en la API con el total correcto y el carrito quedó vacío.
  const { items } = await pedidosDelCliente(e);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ totalCents: 575 });
  const guardado = await page.evaluate(() => window.localStorage.getItem('mercado.carrito.v1'));
  expect(JSON.parse(guardado!).lineas).toHaveLength(0);

  await e.api.dispose();
});
