import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, celular, enlaceDelBuzon, ingresar, sinHmr, unico } from './helpers';

// Spec 002, fase 7 (T069): caminos críticos de las historias 1 a 4 en el navegador, a 375 px, y cada
// pantalla sin desplazamiento horizontal a 360, 375 y 412 px (FR-034, SC-009).

const CLAVE = 'clave-e2e-mercado-1';
const ANCHOS = [360, 375, 412];

/** FR-034: la pantalla actual cabe en cada ancho sin desplazamiento horizontal; vuelve a 375. */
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

async function nuevoContexto(browser: Browser): Promise<BrowserContext> {
  const contexto = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await sinHmr(contexto);
  return contexto;
}

/** El admin crea un puesto en el sector y le asocia un comerciante nuevo; devuelve el id del puesto. */
async function crearPuestoConComerciante(
  page: Page,
  sector: string,
  codigo: string,
  numero: string,
  comerciante: { nombre: string; email: string },
): Promise<string> {
  await page.goto('/admin/puestos/nuevo', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Nuevo puesto' })).toBeVisible();
  await page.getByLabel('Código').fill(codigo);
  await page.getByLabel('Sector').selectOption({ label: sector });
  await page.getByLabel('Número').fill(numero);
  await page.getByRole('button', { name: 'Crear puesto' }).click();
  await expect(page.getByRole('heading', { name: `Puesto ${codigo}` })).toBeVisible();
  const id = page.url().split('/').pop()!;

  await page.getByLabel('Nombre completo').fill(comerciante.nombre);
  await page.getByLabel('Email', { exact: true }).fill(comerciante.email);
  await page.getByLabel('Celular').fill(celular());
  await page.getByRole('button', { name: 'Crear y asociar' }).click();
  await expect(page.getByText(comerciante.email)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quitar comerciante' })).toBeVisible();
  return id;
}

async function cambiarEstado(page: Page, puestoId: string, estado: string, motivo?: string) {
  await page.goto(`/admin/puestos/${puestoId}`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Nuevo estado').selectOption(estado);
  if (motivo) await page.getByLabel(/^Motivo del cambio de estado/).fill(motivo);
  await page.getByRole('button', { name: `Pasar a ${estado.toLowerCase()}` }).click();
  await expect(page.getByLabel('Nuevo estado').locator(`option[value="${estado}"]`)).toHaveCount(0);
}

test.describe.serial('mercado (spec 002) a 375 px', () => {
  const u = unico();
  const sector = `Sector e2e ${u}`;
  const codigoA = `A${u.slice(-8)}`;
  const codigoB = `B${u.slice(-8)}`;
  const comercianteA = { nombre: 'Comerciante A e2e', email: `e2e-merc-a-${u}@mail.com` };
  const comercianteB = { nombre: 'Comerciante B e2e', email: `e2e-merc-b-${u}@mail.com` };
  let admin: Page;
  let comerciante: Page;
  let contextos: BrowserContext[] = [];
  let puestoA = '';
  let puestoB = '';

  test.beforeAll(async ({ browser }) => {
    contextos = [await nuevoContexto(browser), await nuevoContexto(browser)];
    admin = await contextos[0]!.newPage();
    comerciante = await contextos[1]!.newPage();
  });

  test.afterAll(async () => {
    for (const c of contextos) await c.close();
  });

  test('H1 H2 el admin crea sector y puesto, crea un comerciante, lo asocia y activa el puesto', async () => {
    await ingresar(admin, ADMIN.email, ADMIN.password);
    await expect(admin).toHaveURL(/\/admin$/); // el inicio del admin es el dashboard (spec 010)

    await admin.getByRole('link', { name: 'Sectores' }).click();
    await expect(admin.getByRole('heading', { name: 'Sectores' })).toBeVisible();
    await admin.getByLabel('Nombre del sector').fill(sector);
    await admin.getByRole('button', { name: 'Crear sector' }).click();
    await expect(admin.getByText('Sector creado.')).toBeVisible();
    await expect(admin.getByText(sector, { exact: true })).toBeVisible();
    await cabeEnCelulares(admin, 'Sectores');

    puestoA = await crearPuestoConComerciante(admin, sector, codigoA, '1', comercianteA);
    await cabeEnCelulares(admin, 'Puesto (admin)');

    await cambiarEstado(admin, puestoA, 'ACTIVO');
    await expect(admin.getByText('Activo', { exact: true }).first()).toBeVisible();

    await admin.getByRole('link', { name: 'Puestos' }).click();
    await admin.getByLabel('Sector').selectOption({ label: sector });
    const seccion = admin.getByRole('region', { name: sector });
    await expect(seccion.getByText(`N.º 1 · ${codigoA}`)).toBeVisible();
    await expect(seccion.getByText(comercianteA.nombre)).toBeVisible();
    await cabeEnCelulares(admin, 'Plano');

    await admin.goto('/admin/puestos/nuevo', { waitUntil: 'domcontentloaded' });
    await expect(admin.getByRole('heading', { name: 'Nuevo puesto' })).toBeVisible();
    await cabeEnCelulares(admin, 'Nuevo puesto');

    // El puesto de otro comerciante (B), para la prueba de RB-01.
    puestoB = await crearPuestoConComerciante(admin, sector, codigoB, '2', comercianteB);
  });

  test('H3 el comerciante activa su cuenta, edita su tienda y la abre', async () => {
    await comerciante.goto(await enlaceDelBuzon(comercianteA.email, 'activacion'), {
      waitUntil: 'domcontentloaded',
    });
    await comerciante
      .getByLabel('Contraseña', { exact: true })
      .filter({ visible: true })
      .fill(CLAVE);
    await comerciante.getByRole('button', { name: 'Activar cuenta' }).click();
    await expect(comerciante.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();

    // Con un solo puesto, "Mi puesto" lleva directo a él.
    await comerciante.getByRole('link', { name: 'Mi puesto' }).click();
    await expect(comerciante).toHaveURL(new RegExp(`/mi-puesto/${puestoA}$`));
    await expect(comerciante.getByRole('heading', { name: 'Mi tienda' })).toBeVisible();
    await cabeEnCelulares(comerciante, 'Mi tienda');

    await comerciante.getByLabel('Nombre de la tienda').fill(`Tienda e2e ${u}`);
    await comerciante.getByLabel('Descripción (opcional)').fill('Carnes y menudencia');
    // Lunes de 06:00 a 14:00 (valores por defecto al desmarcar "Cerrado").
    await comerciante.getByLabel('Cerrado').first().uncheck();
    await expect(comerciante.getByLabel('Abre (lunes)')).toHaveValue('06:00');
    await comerciante.getByLabel('Cierra (lunes)').fill('13:30');
    await comerciante.getByRole('button', { name: 'Guardar tienda' }).click();
    await expect(comerciante.getByText('Tienda guardada.')).toBeVisible();
    await expect(comerciante.getByRole('heading', { name: `Tienda e2e ${u}` })).toBeVisible();

    await comerciante.getByRole('button', { name: 'Abrir tienda' }).click();
    await expect(comerciante.getByRole('button', { name: 'Cerrar tienda' })).toBeVisible();
    await expect(comerciante.getByText('Tienda abierta')).toBeVisible();
    await cabeEnCelulares(comerciante, 'Mi tienda abierta');
  });

  test('RB-01 un puesto ajeno y uno inexistente muestran la misma pantalla "No tienes acceso a este puesto"', async () => {
    const pantallaDe = async (id: string) => {
      await comerciante.goto(`/mi-puesto/${id}`, { waitUntil: 'domcontentloaded' });
      await expect(
        comerciante.getByRole('heading', { name: 'No tienes acceso a este puesto' }),
      ).toBeVisible();
      return comerciante.getByRole('main').innerText();
    };

    const ajeno = await pantallaDe(puestoB);
    await cabeEnCelulares(comerciante, 'Sin acceso');
    const inexistente = await pantallaDe(randomUUID());
    expect(inexistente).toBe(ajeno);
    // Nada del puesto de B llega a la pantalla.
    for (const dato of [codigoB, comercianteB.nombre, comercianteB.email]) {
      expect(ajeno).not.toContain(dato);
    }
  });

  test('FR-021 con el puesto SUSPENDIDO, la tienda es de solo lectura con aviso, sin editar ni abrir', async () => {
    await cambiarEstado(admin, puestoA, 'SUSPENDIDO', 'Reclamo de prueba e2e');

    await comerciante.goto(`/mi-puesto/${puestoA}`, { waitUntil: 'domcontentloaded' });
    await expect(comerciante.getByText(/tu tienda es de solo lectura/)).toBeVisible();
    await expect(comerciante.getByText(`Tienda e2e ${u}`).first()).toBeVisible();
    // Motivo de tienda cerrada (FR-022).
    await expect(comerciante.getByText('El puesto está suspendido', { exact: true })).toBeVisible();
    for (const boton of ['Guardar tienda', 'Abrir tienda', 'Cerrar tienda']) {
      await expect(comerciante.getByRole('button', { name: boton })).toHaveCount(0);
    }
    await expect(comerciante.getByLabel('Nombre de la tienda')).toHaveCount(0);
    await cabeEnCelulares(comerciante, 'Mi tienda suspendida');
  });
});
