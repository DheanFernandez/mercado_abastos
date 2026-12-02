import { expect, test } from '@playwright/test';
import {
  ADMIN,
  celular,
  enlaceDelBuzon,
  ingresar,
  sinDesplazamientoHorizontal,
  sinHmr,
  unico,
} from './helpers';

const CLAVE = 'clave-e2e-web-1';
const NUEVA = 'clave-e2e-web-2';

test.beforeEach(async ({ context }) => {
  await sinHmr(context);
});

test('H5 el admin crea un usuario, este activa su cuenta con el enlace del correo e inicia sesión', async ({
  page,
  browser,
}) => {
  const email = `e2e-alta-${unico()}@mail.com`;

  await ingresar(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/admin$/); // el inicio del admin es el dashboard (spec 010)
  await page.getByRole('link', { name: 'Usuarios' }).click();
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
  // Spec 002 (T068): tras iniciar sesión, el comerciante va a su puesto.
  await expect(invitado).toHaveURL(/\/mi-puesto$/);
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
  // Esperar a que el ingreso termine: navegar a /perfil con el inicio de sesión aún en vuelo lo cancelaba y la
  // pantalla quedaba sin sesión (carrera de la propia prueba; fallaba solo a veces en la corrida completa).
  await page.waitForURL((url) => !url.pathname.startsWith('/ingresar'));
  await page.goto('/perfil', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
  await sinDesplazamientoHorizontal(page);
});
