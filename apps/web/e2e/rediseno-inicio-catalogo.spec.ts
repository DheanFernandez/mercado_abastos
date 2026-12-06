import { expect, test, type Page } from '@playwright/test';
import { sinDesplazamientoHorizontal, sinHmr } from './helpers';

// Spec 011, historia 1 (T056–T058): cabecera única, Inicio con hero y Catálogo. Usa los datos de `pnpm dev:seed-catalog`
// (categoría «Frutas» con productos en FRU-01 y FRU-02). Sin sesión.

const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';

test.beforeEach(async ({ context }) => {
  await sinHmr(context);
});

async function totalDeLaApi(query: string): Promise<number> {
  const res = await fetch(`${API}/api/v1/marketplace/products?${query}&limit=1`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { total: number }).total;
}

test('la cabecera es única y fija, y en 360 px hay hamburguesa', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/catalogo', { waitUntil: 'domcontentloaded' });
  const cabecera = page.getByTestId('cabecera');
  await expect(cabecera).toHaveCount(1);
  expect(await cabecera.evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
  await expect(page.getByTestId('menu-movil')).toBeVisible();
  await page.getByTestId('menu-movil').click();
  const menu = page.getByRole('dialog');
  await expect(menu.getByRole('link', { name: 'Catálogo' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('/tiendas y /buscar redirigen al catálogo conservando la búsqueda', async ({ page }) => {
  await page.goto('/tiendas', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL((u) => u.pathname === '/catalogo');
  await page.goto('/buscar?q=tomate', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(
    (u) => u.pathname === '/catalogo' && u.searchParams.get('q') === 'tomate',
  );
});

test('el buscador del hero lleva al catálogo y la búsqueda ignora tildes y mayúsculas', async ({
  page,
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  // `toPass` por si el envío llega antes de que la página se hidrate (el campo aún no es controlado).
  await expect(async () => {
    await page.getByRole('search').getByRole('searchbox').fill('PLATANO');
    await page.getByRole('search').getByRole('button', { name: 'Buscar' }).click();
    await expect(page).toHaveURL(
      (u) => u.pathname === '/catalogo' && u.searchParams.get('q') === 'PLATANO',
      { timeout: 3000 },
    );
  }).toPass({ timeout: 20_000 });
  await expect(page.getByTestId('tarjeta-producto').first()).toBeVisible();
  await expect(page.getByTestId('tarjeta-producto').first()).toContainText(/pl[aá]tano/i);
});

test('orden y categoría quedan en la URL, sobreviven a recargar y "N productos" es el total de la API', async ({
  page,
}) => {
  await page.goto('/catalogo', { waitUntil: 'domcontentloaded' });
  await page
    .getByRole('navigation', { name: 'Categorías' })
    .getByRole('button', { name: 'Frutas', exact: true })
    .click();
  await expect(page).toHaveURL((u) => u.searchParams.get('categoria') === 'frutas');
  await page.getByTestId('ordenar-por').selectOption('precio_asc');
  await expect(page).toHaveURL((u) => u.searchParams.get('orden') === 'precio_asc');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('ordenar-por')).toHaveValue('precio_asc');
  const total = await totalDeLaApi('categoria=frutas');
  await expect(page.getByTestId('total-productos')).toHaveText(
    `${total} ${total === 1 ? 'producto' : 'productos'}`,
  );
});

test('"Cargar más" no repite productos', async ({ page }) => {
  await page.goto('/catalogo', { waitUntil: 'domcontentloaded' });
  const tarjetas = page.getByTestId('tarjeta-producto');
  await expect(tarjetas.first()).toBeVisible();
  const boton = page.getByRole('button', { name: 'Cargar más' });
  test.skip(!(await boton.isVisible()), 'el catálogo local tiene una sola página');
  await boton.click();
  await expect.poll(() => tarjetas.count()).toBeGreaterThan(20);
  const hrefs = await page
    .locator('[data-testid="tarjeta-producto"] a[href^="/producto/"]')
    .evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(new Set(hrefs).size).toBe(hrefs.length);
});

test('"Agregar" pasa a ser un control de cantidad', async ({ page }) => {
  await page.goto('/catalogo?categoria=frutas', { waitUntil: 'domcontentloaded' });
  const primera = page.getByTestId('tarjeta-producto').first();
  await primera.getByRole('button', { name: /^Agregar .* al carrito$/ }).click();
  await expect(primera.getByRole('group', { name: /^Cantidad de/ })).toBeVisible();
  await expect(page.getByTestId('carrito-contador')).toHaveText('1');
});

test('el carrusel se maneja con el teclado y no avanza solo con movimiento reducido', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const puntos = page.getByTestId('hero-carrusel').getByRole('tab');
  await expect(puntos).toHaveCount(3);
  await expect(puntos.nth(0)).toHaveAttribute('aria-selected', 'true');
  await page.waitForTimeout(6500);
  await expect(puntos.nth(0)).toHaveAttribute('aria-selected', 'true');
  await puntos.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(puntos.nth(1)).toHaveAttribute('aria-selected', 'true');
});

for (const ancho of [360, 412, 768]) {
  test(`sin desbordes horizontales a ${ancho} px en / y /catalogo`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    for (const ruta of ['/', '/catalogo']) {
      await page.goto(ruta, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('cabecera')).toBeVisible();
      await sinDesplazamientoHorizontal(page);
    }
  });
}

test('SC-001 un invitado llega a un producto en el carrito en menos de 3 clics', async ({
  page,
}: {
  page: Page;
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  let clics = 0;
  await page
    .getByTestId('categorias-circulos')
    .getByRole('link', { name: 'Frutas', exact: true })
    .click();
  clics++;
  // La lista se vuelve a cargar con el filtro: se espera a que desaparezca el esqueleto antes de pulsar.
  await page.waitForURL(/categoria=/);
  await expect(page.locator('main [aria-hidden="true"].rounded-tarjeta')).toHaveCount(0);
  await page
    .getByTestId('tarjeta-producto')
    .first()
    .getByRole('button', { name: /^Agregar/ })
    .click();
  clics++;
  await expect(page.getByTestId('carrito-contador')).toHaveText('1');
  expect(clics).toBeLessThan(3);
});
