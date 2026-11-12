import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const BUZON = path.resolve(__dirname, '../../api/.correos');
const ADMIN = { email: 'admin@mercado.local', password: 'admin-local-123' };
const CLAVE = 'clave-e2e-web-1';
const NUEVA = 'clave-e2e-web-2';

const unico = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const celular = () => `9${String(Date.now()).slice(-8)}`;

/** Enlace del correo más reciente del tipo indicado para ese email (espera a que el worker lo escriba). */
async function enlaceDelBuzon(email: string, tipo: 'activacion' | 'recuperacion'): Promise<string> {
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
async function sinHmr(contexto: BrowserContext) {
  await contexto.routeWebSocket(/\/_next\/(webpack-)?hmr/, (ws) => {
    // El cliente de desarrollo necesita la conexión para hidratar; solo se descartan los avisos de recarga.
    const servidor = ws.connectToServer();
    servidor.onMessage((m) => {
      if (!String(m).includes('"restart"')) ws.send(m);
    });
    ws.onMessage((m) => servidor.send(m));
  });
}

test.beforeEach(async ({ context }) => {
  await sinHmr(context);
});

async function ingresar(page: Page, email: string, password: string) {
  await page.goto('/ingresar', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toBeVisible();
  await page.getByLabel('Email').filter({ visible: true }).fill(email);
  await page.getByLabel('Contraseña', { exact: true }).filter({ visible: true }).fill(password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

async function sinDesplazamientoHorizontal(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

test('H5 el admin crea un usuario, este activa su cuenta con el enlace del correo e inicia sesión', async ({
  page,
  browser,
}) => {
  const email = `e2e-alta-${unico()}@mail.com`;

  await ingresar(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/admin\/usuarios$/);
  await page.getByRole('link', { name: 'Nuevo usuario' }).click();
  await expect(page.getByRole('heading', { name: 'Nuevo usuario' })).toBeVisible();
  await page.getByLabel('Nombre completo').filter({ visible: true }).fill('Comerciante Prueba');
  await page.getByLabel('Email').filter({ visible: true }).fill(email);
  await page.getByLabel('Celular').filter({ visible: true }).fill(celular());
  await page.getByLabel('Rol').filter({ visible: true }).selectOption('COMERCIANTE');
  await page.getByRole('button', { name: 'Crear usuario' }).click();
  await expect(page.getByRole('heading', { name: 'Comerciante Prueba' })).toBeVisible();

  // La persona invitada abre el enlace en otro navegador, sin sesión.
  const enlace = await enlaceDelBuzon(email, 'activacion');
  const contexto = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await sinHmr(contexto);
  const invitado = await contexto.newPage();
  await invitado.goto(enlace, { waitUntil: 'domcontentloaded' });
  // El token no queda en la URL, y la página no dice que el enlace es inválido.
  await expect(
    invitado.getByLabel('Contraseña', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  expect(invitado.url()).not.toContain('#t=');
  await expect(invitado.getByText('El enlace no es válido')).toHaveCount(0);
  await invitado.getByLabel('Contraseña', { exact: true }).filter({ visible: true }).fill(CLAVE);
  await invitado.getByRole('button', { name: 'Activar cuenta' }).click();
  await expect(invitado).toHaveURL(/\/perfil$/);
  await expect(invitado.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
  await invitado.getByRole('button', { name: 'Salir' }).click();
  await expect(invitado).toHaveURL(/\/ingresar$/);

  await ingresar(invitado, email, CLAVE);
  await expect(invitado).toHaveURL(/\/perfil$/);
  await contexto.close();
});

test('H7 olvidé mi contraseña: el enlace del buzón permite restablecer e ingresar con la nueva', async ({
  page,
}) => {
  const email = `e2e-reset-${unico()}@mail.com`;

  await page.goto('/registro', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Nombre completo').filter({ visible: true }).fill('Cliente Prueba');
  await page.getByLabel('Email').filter({ visible: true }).fill(email);
  await page.getByLabel('Celular').filter({ visible: true }).fill(celular());
  await page.getByLabel('Contraseña', { exact: true }).filter({ visible: true }).fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page).toHaveURL(/\/perfil$/);
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page).toHaveURL(/\/ingresar$/);

  await page.getByRole('link', { name: 'Olvidé mi contraseña' }).click();
  await expect(page.getByRole('heading', { name: 'Olvidé mi contraseña' })).toBeVisible();
  await page.getByLabel('Email').filter({ visible: true }).fill(email);
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await expect(page.getByText('Si el email está registrado')).toBeVisible();

  await page.goto(await enlaceDelBuzon(email, 'recuperacion'), { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Contraseña nueva').filter({ visible: true })).toBeVisible();
  expect(page.url()).not.toContain('#t=');
  await expect(page.getByText('El enlace no es válido')).toHaveCount(0);
  await page.getByLabel('Contraseña nueva').filter({ visible: true }).fill(NUEVA);
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await expect(page.getByText('cambiaste tu contraseña')).toBeVisible();

  await ingresar(page, email, CLAVE);
  await expect(page.getByText('El email o la contraseña no son correctos.')).toBeVisible();
  await ingresar(page, email, NUEVA);
  await expect(page).toHaveURL(/\/perfil$/);
});

test('FR-040 el perfil y el ingreso caben en 375 px sin desplazamiento horizontal', async ({
  page,
}) => {
  await page.goto('/ingresar', { waitUntil: 'domcontentloaded' });
  await sinDesplazamientoHorizontal(page);

  await ingresar(page, ADMIN.email, ADMIN.password);
  await page.goto('/perfil', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
  await sinDesplazamientoHorizontal(page);
});
