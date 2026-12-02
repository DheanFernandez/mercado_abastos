import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { ADMIN, celular, enlaceDelBuzon, ingresar, sinHmr, unico } from './helpers';

// Spec 003, fase 10 (T060): camino crítico a 375 px. El comerciante crea un producto, sube una foto y la ve
// como principal en la lista de su puesto. La API local usa el almacén en memoria (da por subido el objeto
// al firmar); el `PUT` a la URL firmada y la lectura de la imagen pública se interceptan en el navegador.

const CLAVE = 'clave-e2e-catalogo-1';
const ANCHOS = [360, 375, 412];

// PNG de 1×1 píxel: el navegador lo decodifica, lo reduce y lo exporta a WebP.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': '*',
  'access-control-allow-headers': '*',
};

/** Con `CAPTURAS=1` guarda una captura a 375 px en docs/evidencias/003-capturas (evidencia, T064). */
/** Ancho y alto de un WebP con pérdida (VP8) dentro de un cuerpo multipart. */
function dimensionesWebp(cuerpo: Buffer): { ancho: number; alto: number } {
  const inicio = cuerpo.indexOf(Buffer.from([0x9d, 0x01, 0x2a]));
  expect(inicio, 'cabecera VP8 en el cuerpo subido').toBeGreaterThan(0);
  return {
    ancho: cuerpo.readUInt16LE(inicio + 3) & 0x3fff,
    alto: cuerpo.readUInt16LE(inicio + 5) & 0x3fff,
  };
}

async function captura(page: Page, nombre: string) {
  if (!process.env.CAPTURAS) return;
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({
    path: path.resolve(__dirname, `../../../docs/evidencias/003-capturas/${nombre}.png`),
    fullPage: true,
  });
}

async function cabeEnCelulares(page: Page, pantalla: string) {
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: 812 });
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, `${pantalla} a ${ancho} px`).toBeLessThanOrEqual(clientWidth);
  }
  await page.setViewportSize({ width: 375, height: 812 });
}

test('H3 el comerciante crea un producto con imagen y lo ve en su puesto, a 375 px', async ({
  browser,
}) => {
  const u = unico();
  const categoria = `Frutas e2e ${u}`;
  const sector = `Sector cat ${u}`;
  const codigo = `C${u.slice(-8)}`;
  const comerciante = { nombre: 'Comerciante catálogo e2e', email: `e2e-cat-${u}@mail.com` };
  const producto = `Plátano e2e ${u}`;

  const ctxAdmin = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const ctxCom = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await sinHmr(ctxAdmin);
  await sinHmr(ctxCom);
  // El indicador de `next dev` (esquina inferior) puede quedar sobre un botón y tapar el clic.
  for (const ctx of [ctxAdmin, ctxCom]) {
    await ctx.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const estilo = document.createElement('style');
        estilo.textContent = 'nextjs-portal { display: none !important; }';
        document.head.append(estilo);
      });
    });
  }
  const admin = await ctxAdmin.newPage();
  const com = await ctxCom.newPage();

  // Storage interceptado: la subida firmada y la imagen pública.
  const subidas: { metodo: string; tipo: string | undefined; bytes: number; cuerpo: Buffer }[] = [];
  await ctxCom.route('**/object/upload/sign/**', async (route) => {
    const peticion = route.request();
    if (peticion.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    subidas.push({
      metodo: peticion.method(),
      tipo: peticion.postData()?.match(/image\/webp/) ? 'image/webp' : undefined,
      bytes: peticion.postDataBuffer()?.length ?? 0,
      cuerpo: peticion.postDataBuffer() ?? Buffer.alloc(0),
    });
    await route.fulfill({ status: 200, headers: CORS, json: { Key: 'mercado-imagenes/e2e' } });
  });
  await ctxCom.route('**/object/public/**', (route) =>
    route.fulfill({ status: 200, headers: CORS, contentType: 'image/png', body: PNG_1X1 }),
  );

  // --- Admin: categoría, sector, puesto con comerciante, puesto activo ---
  await ingresar(admin, ADMIN.email, ADMIN.password);
  await expect(admin).toHaveURL(/\/admin$/); // el inicio del admin es el dashboard (spec 010)

  await admin.getByRole('link', { name: 'Categorías' }).click();
  await expect(admin.getByRole('heading', { name: 'Categorías' })).toBeVisible();
  await admin.getByLabel('Nombre de la categoría').fill(categoria);
  await admin.getByRole('button', { name: 'Crear categoría' }).click();
  await expect(admin.getByText('Categoría creada.')).toBeVisible();
  await expect(admin.getByText(categoria, { exact: true })).toBeVisible();
  await cabeEnCelulares(admin, 'Categorías');
  await captura(admin, '01-admin-categorias');

  await admin.getByRole('link', { name: 'Sectores' }).click();
  await admin.getByLabel('Nombre del sector').fill(sector);
  await admin.getByRole('button', { name: 'Crear sector' }).click();
  await expect(admin.getByText('Sector creado.')).toBeVisible();

  await admin.goto('/admin/puestos/nuevo', { waitUntil: 'domcontentloaded' });
  await admin.getByLabel('Código').fill(codigo);
  await admin.getByLabel('Sector').selectOption({ label: sector });
  await admin.getByLabel('Número').fill('1');
  await admin.getByRole('button', { name: 'Crear puesto' }).click();
  await expect(admin.getByRole('heading', { name: `Puesto ${codigo}` })).toBeVisible();
  const puestoId = admin.url().split('/').pop()!;
  await admin.getByLabel('Nombre completo').fill(comerciante.nombre);
  await admin.getByLabel('Email', { exact: true }).fill(comerciante.email);
  await admin.getByLabel('Celular').fill(celular());
  await admin.getByRole('button', { name: 'Crear y asociar' }).click();
  await expect(admin.getByRole('button', { name: 'Quitar comerciante' })).toBeVisible();
  await admin.getByLabel('Nuevo estado').selectOption('ACTIVO');
  await admin.getByRole('button', { name: 'Pasar a activo' }).click();
  await expect(admin.getByLabel('Nuevo estado').locator('option[value="ACTIVO"]')).toHaveCount(0);
  // Sin imagen de tienda: marcador genérico en el puesto del admin.
  await expect(admin.getByRole('img', { name: 'Sin imagen' })).toBeVisible();

  // --- Comerciante: activa su cuenta y entra a sus productos ---
  await com.goto(await enlaceDelBuzon(comerciante.email, 'activacion'), {
    waitUntil: 'domcontentloaded',
  });
  await com.getByLabel('Contraseña', { exact: true }).filter({ visible: true }).fill(CLAVE);
  await com.getByRole('button', { name: 'Activar cuenta' }).click();
  await expect(com.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
  await com.getByRole('link', { name: 'Mi puesto' }).click();
  await expect(com).toHaveURL(new RegExp(`/mi-puesto/${puestoId}$`));

  // Imagen de la tienda: marcador genérico y luego la imagen subida (PUT interceptado).
  await expect(com.getByRole('heading', { name: 'Imagen de la tienda' })).toBeVisible();
  await expect(com.getByRole('img', { name: 'Sin imagen' })).toBeVisible();
  await com.getByLabel('Subir imagen de la tienda').setInputFiles({
    name: 'tienda.png',
    mimeType: 'image/png',
    buffer: PNG_1X1,
  });
  const imagenTienda = com.getByRole('img', { name: /^Imagen de / });
  await expect(imagenTienda).toBeVisible();
  await expect
    .poll(() => imagenTienda.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(com.getByRole('button', { name: 'Quitar imagen' })).toBeVisible();
  await cabeEnCelulares(com, 'Mi tienda con imagen');
  await captura(com, '02-mi-tienda-con-imagen');

  await com.getByRole('link', { name: 'Mis productos' }).click();
  await expect(com.getByRole('heading', { name: 'Productos' })).toBeVisible();
  await expect(com.getByText('Aún no tienes productos en este puesto.')).toBeVisible();
  await cabeEnCelulares(com, 'Lista de productos vacía');
  await captura(com, '03-productos-vacia');

  // Crear el producto (por kilo, 3.50 soles, 10 kg).
  await com.getByRole('link', { name: 'Nuevo producto' }).click();
  await expect(com.getByRole('heading', { name: 'Nuevo producto' })).toBeVisible();
  await com.getByLabel('Nombre del producto').fill(producto);
  await com.getByLabel('Categoría').filter({ visible: true }).selectOption({ label: categoria });
  await com.getByLabel('Presentación').fill('kg');
  await com.getByLabel('Precio (S/)').fill('3.50');
  await com.getByLabel('Modo de venta').selectOption('POR_KILO');
  await com.getByLabel('Stock inicial (kg)').fill('10');
  await cabeEnCelulares(com, 'Nuevo producto');
  await captura(com, '04-nuevo-producto');
  await com.getByRole('button', { name: 'Crear producto' }).click();
  await expect(com.getByRole('heading', { name: producto })).toBeVisible();
  await expect(com.getByText('Hay 10.000 kg.')).toBeVisible();

  // Subir la foto: se comprime a WebP y se sube a la URL firmada (interceptada).
  await com.getByLabel('Añadir foto').setInputFiles({
    name: 'platano.png',
    mimeType: 'image/png',
    buffer: PNG_1X1,
  });
  await expect(com.getByText('Imagen principal')).toBeVisible();
  expect(subidas).toHaveLength(2); // tienda + producto
  expect(subidas[1]).toMatchObject({ metodo: 'PUT', tipo: 'image/webp' });
  expect(subidas[1]!.bytes).toBeGreaterThan(0);
  const foto = com.getByRole('img', { name: `Foto 1 de ${producto}` });
  await expect(foto).toBeVisible();
  await expect
    .poll(() => foto.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  // Una foto grande (3000×2000) se reduce a 1280 px de lado mayor antes de subirse (FR-017).
  const grande = await com.evaluate(() => {
    const lienzo = document.createElement('canvas');
    lienzo.width = 3000;
    lienzo.height = 2000;
    const c = lienzo.getContext('2d')!;
    const degradado = c.createLinearGradient(0, 0, 3000, 2000);
    degradado.addColorStop(0, '#e11d48');
    degradado.addColorStop(1, '#2563eb');
    c.fillStyle = degradado;
    c.fillRect(0, 0, 3000, 2000);
    return lienzo.toDataURL('image/png').split(',')[1]!;
  });
  await com.getByLabel('Añadir foto').setInputFiles({
    name: 'grande.png',
    mimeType: 'image/png',
    buffer: Buffer.from(grande, 'base64'),
  });
  await expect(com.getByRole('img', { name: `Foto 2 de ${producto}` })).toBeVisible();
  expect(subidas).toHaveLength(3);
  expect(dimensionesWebp(subidas[2]!.cuerpo)).toEqual({ ancho: 1280, alto: 853 });
  // La principal sigue siendo la primera; la segunda se puede hacer principal.
  await com.getByRole('button', { name: 'Hacer principal' }).click();
  await expect(com.getByText('Imagen principal')).toHaveCount(1);

  // Ajustar el stock con motivo.
  await com.getByLabel('Nuevo stock (kg)').fill('8.500');
  await com.getByLabel('Motivo del ajuste').fill('merma del día');
  await com.getByRole('button', { name: 'Ajustar stock' }).click();
  await expect(com.getByText('Stock actualizado.')).toBeVisible();
  await expect(com.getByText('Hay 8.500 kg.')).toBeVisible();
  await cabeEnCelulares(com, 'Producto con imagen');
  await captura(com, '05-producto-con-imagen-y-stock');

  // Lo ve en la lista de su puesto con la miniatura como principal.
  await com.getByRole('link', { name: 'Volver a los productos' }).first().click();
  const fila = com.getByRole('link', { name: new RegExp(producto) });
  await expect(fila).toBeVisible();
  await expect(fila).toContainText('S/ 3.50');
  await expect(fila).toContainText('8.500 kg');
  const miniatura = fila.getByRole('img', { name: `Foto de ${producto}` });
  await expect(miniatura).toBeVisible();
  await expect
    .poll(() => miniatura.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await cabeEnCelulares(com, 'Lista de productos');
  await captura(com, '06-lista-con-miniatura');

  await ctxAdmin.close();
  await ctxCom.close();
});
