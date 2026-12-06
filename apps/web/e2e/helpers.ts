import { expect, type BrowserContext, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Ayudas comunes de las pruebas de navegador (auth.spec.ts y mercado.spec.ts).

const BUZON = path.resolve(__dirname, '../../api/.correos');
export const ADMIN = { email: 'admin@mercado.local', password: 'admin-local-123' };

export const unico = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
export const celular = () => `9${String(Date.now()).slice(-8)}`;

/** Enlace del correo más reciente del tipo indicado para ese email (espera a que el worker lo escriba). */
export async function enlaceDelBuzon(
  email: string,
  tipo: 'activacion' | 'recuperacion',
): Promise<string> {
  for (let intento = 0; intento < 40; intento++) {
    const archivos = readdirSync(BUZON)
      .filter((f) => f.endsWith(`-${tipo}.txt`))
      .sort()
      .reverse();
    for (const archivo of archivos) {
      const texto = readFileSync(path.join(BUZON, archivo), 'utf-8');
      if (!texto.includes(`Para: ${email}`)) continue;
      const enlace = texto.match(/https?:\/\/\S+#t=[A-Za-z0-9_-]+/)?.[0];
      if (enlace) return enlace;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No llegó el correo de ${tipo} para ${email} a ${BUZON}`);
}

/**
 * Sin HMR: `next dev` puede enviar avisos de recompilación que recargan la página (y una recarga borra el
 * estado de la pantalla). Las pruebas miran la app, no el servidor de desarrollo.
 */
export async function sinHmr(contexto: BrowserContext) {
  await contexto.routeWebSocket(/\/_next\/(webpack-)?hmr/, (ws) => {
    // El cliente de desarrollo necesita la conexión para hidratar; solo se descartan los avisos de recarga.
    const servidor = ws.connectToServer();
    servidor.onMessage((m) => {
      if (!String(m).includes('"restart"')) ws.send(m);
    });
    ws.onMessage((m) => servidor.send(m));
  });
}

export async function ingresar(page: Page, email: string, password: string) {
  await page.goto('/ingresar', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toBeVisible();
  await page.getByLabel('Email').filter({ visible: true }).fill(email);
  await page.getByLabel('Contraseña', { exact: true }).filter({ visible: true }).fill(password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

export async function sinDesplazamientoHorizontal(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

/** Abre el menú de la cabecera: el panel móvil (≤ 768 px) o el desplegable de la cuenta (escritorio). */
export async function abrirMenu(page: Page) {
  const movil = page.getByTestId('menu-movil');
  if (await movil.isVisible()) await movil.click();
  else await page.getByTestId('menu-cuenta').click();
}

/** Cierra la sesión desde la cabecera (abre el menú y pulsa «Salir»). */
export async function salir(page: Page) {
  await abrirMenu(page);
  await page
    .getByRole('button', { name: 'Salir' })
    .or(page.getByRole('menuitem', { name: 'Salir' }))
    .click();
}

/** Va a una sección con el menú de la cabecera (en móvil, el panel; en escritorio, el enlace de la barra). */
export async function irA(page: Page, nombre: string, exacto = false) {
  const movil = page.getByTestId('menu-movil');
  if (await movil.isVisible()) {
    await movil.click();
    await page.getByRole('dialog').getByRole('link', { name: nombre, exact: exacto }).click();
  } else {
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: nombre, exact: exacto })
      .click();
  }
}
