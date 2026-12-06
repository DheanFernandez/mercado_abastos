import { expect, test, type Page } from '@playwright/test';
import { ADMIN, abrirMenu, ingresar, sinHmr, irA } from './helpers';
import {
  CLAVE,
  botonPagarEntrega,
  cabeEnCelulares,
  captura,
  contarToques,
  leerToques,
  lineaGuardada,
  pedidosDelCliente,
  precargarCarrito,
  prepararEscenario,
  sinIndicadorDev,
  DIRECCION,
} from './pedidos-helpers';

// Spec 005+006, fase 9 (T068): compra en varios puestos a 375 px, de la portada al estado del pedido. Los datos
// se preparan por la API (pedidos-helpers.ts); la API y la web deben estar en marcha (ver playwright.config.ts).

async function paginaNueva(browser: import('@playwright/test').Browser): Promise<Page> {
  const contexto = await browser.newContext({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  await sinHmr(contexto);
  const page = await contexto.newPage();
  await sinIndicadorDev(page);
  return page;
}

const seccion = (page: Page, tienda: string) =>
  page.getByRole('region', { name: `Subpedido de ${tienda}` });

test('SC-009 tienda → carrito con 2 puestos → pedido → el comerciante acepta → el cliente ve el estado', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await paginaNueva(browser);

  // --- Portada y tienda A: agregar el plátano (0,25 kg) ---
  await cli.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(
    cli.getByRole('heading', { name: 'Todo el mercado en un solo carrito' }),
  ).toBeVisible();
  await expect(cli.getByRole('link', { name: e.a.tienda }).first()).toBeVisible();
  await cabeEnCelulares(cli, 'Portada');
  await captura(cli, '01-portada');

  const inicioCompra = Date.now(); // SC-002: de abrir la tienda a pedido creado
  await cli.getByRole('link', { name: e.a.tienda }).first().click();
  await expect(cli.getByRole('heading', { name: e.a.tienda })).toBeVisible();
  await cli.getByRole('button', { name: `Agregar ${e.platano.nombre} al carrito` }).click();
  await expect(cli.getByText('En tu carrito: 0,25 kg')).toBeVisible();
  await cabeEnCelulares(cli, 'Tienda');
  await captura(cli, '02-tienda');

  // --- Tienda B → detalle de la palta: 2 unidades con el botón + ---
  await abrirMenu(cli);
  await cli.getByRole('dialog').getByRole('link', { name: 'Catálogo' }).click();
  await expect(cli.getByRole('heading', { name: 'Catálogo de productos' })).toBeVisible();
  await cli.getByRole('search').getByRole('searchbox').fill(e.palta.nombre);
  await cli.getByRole('search').getByRole('button', { name: 'Buscar' }).click();
  await cli.getByRole('link', { name: e.b.tienda }).first().click();
  await cli.getByRole('link', { name: e.palta.nombre }).click();
  await expect(cli.getByRole('heading', { name: e.palta.nombre })).toBeVisible();
  await expect(cli.getByText('S/ 2.00').filter({ visible: true })).toBeVisible();
  await cli.getByRole('button', { name: `Agregar 1 unidad de ${e.palta.nombre}` }).click();
  await expect(cli.getByTestId('cantidad')).toHaveText('2 unidades');
  await cli.getByRole('button', { name: 'Agregar al carrito' }).click();
  await expect(cli.getByText('Agregaste 2 unidades al carrito.')).toBeVisible();
  await cabeEnCelulares(cli, 'Detalle de producto');
  await captura(cli, '03-detalle');

  // --- Búsqueda global (sin mayúsculas) ---
  await cli.goto(`/buscar?q=${encodeURIComponent(e.palta.nombre.toLowerCase())}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(cli.getByRole('link', { name: e.palta.nombre })).toBeVisible();
  await cabeEnCelulares(cli, 'Búsqueda');
  await captura(cli, '04-buscar');

  // --- Carrito: dos puestos, −/+ de 0,25 kg, subtotales y total en soles ---
  await expect(cli.getByTestId('carrito-contador')).toHaveText('2');
  await cli.getByTestId('nav-carrito').click();
  await expect(cli.getByRole('heading', { name: 'Mi carrito' })).toBeVisible();
  await expect(cli.getByTestId('tarjeta-puesto')).toHaveCount(2);
  await cli.getByRole('button', { name: `Agregar 0,25 kg de ${e.platano.nombre}` }).click();
  await expect(cli.getByText('0,50 kg')).toBeVisible();
  // Sin sesión no hay cotización: el envío y el total se ven al ingresar.
  await expect(cli.getByTestId('resumen-total')).toHaveText('—');

  // El carrito sobrevive a recargar la página.
  await cli.reload({ waitUntil: 'domcontentloaded' });
  await expect(cli.getByTestId('tarjeta-puesto')).toHaveCount(2);
  await expect(cli.getByText('0,50 kg')).toBeVisible();

  // --- Sin sesión, continuar lleva a ingresar y vuelve con el carrito intacto ---
  await cli.getByRole('link', { name: 'Ingresar para continuar' }).click();
  await expect(cli.getByRole('heading', { name: 'Ingresar' })).toBeVisible();
  await cli.getByLabel('Email').filter({ visible: true }).fill(e.cliente.email);
  await cli.getByLabel('Contraseña', { exact: true }).filter({ visible: true }).fill(CLAVE);
  await cli.getByRole('button', { name: 'Ingresar' }).click();
  // Solo la ruta: la URL de ingreso (`/ingresar?siguiente=/carrito`) también termina en «/carrito».
  await expect(cli).toHaveURL((url) => url.pathname === '/carrito');
  await expect(cli.getByRole('heading', { name: 'Mi carrito' })).toBeVisible();
  await expect(cli.getByTestId('resumen-subtotal')).toHaveText('S/ 5.75');
  await expect(cli.getByTestId('subtotal-puesto').first()).toHaveText('S/ 1.75');
  await expect(cli.getByTestId('subtotal-puesto').last()).toHaveText('S/ 4.00');
  await cabeEnCelulares(cli, 'Carrito');
  await captura(cli, '05-carrito');

  // --- Confirmar: dos toques y se ve el pedido ---
  await cli.getByRole('button', { name: 'Continuar' }).click();
  await expect(cli.getByRole('heading', { name: 'Entrega' })).toBeVisible();
  await expect(cli.getByTestId('resumen-productos')).toHaveText('2');
  await expect(cli.getByTestId('resumen-puestos')).toHaveText('2');
  await expect(cli.getByTestId('resumen-subtotal')).toHaveText('S/ 5.75');
  await captura(cli, '06-confirmar');
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  await botonPagarEntrega(cli).click();
  await expect(cli).toHaveURL(/\/pedidos\/[0-9a-f-]{36}$/);
  await expect(cli.getByRole('heading', { name: 'Tu pedido' })).toBeVisible();
  // SC-002: la compra de 2 puestos, desde abrir la tienda hasta el pedido creado, tarda menos de 3 minutos.
  expect(Date.now() - inicioCompra, 'duración de la compra en ms').toBeLessThan(180_000);
  await expect(
    seccion(cli, e.a.tienda).getByTestId('etiqueta-estado').filter({ hasText: 'En preparación' }),
  ).toBeVisible();
  await expect(
    seccion(cli, e.b.tienda).getByTestId('etiqueta-estado').filter({ hasText: 'En preparación' }),
  ).toBeVisible();
  await expect(cli.getByText('S/ 5.75').first()).toBeVisible();
  await expect(cli.getByTestId('nav-carrito')).toBeVisible();
  await expect(cli.getByTestId('carrito-contador')).toHaveCount(0); // sin contador
  await cabeEnCelulares(cli, 'Detalle del pedido');
  await captura(cli, '07-pedido');

  const { items } = await pedidosDelCliente(e);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ totalCents: 575 });
  expect(items[0]!.subOrders).toHaveLength(2);

  // --- El comerciante del puesto A acepta su subpedido ---
  const com = await paginaNueva(browser);
  await ingresar(com, e.a.comerciante.email, CLAVE);
  await expect(com).toHaveURL(/\/mi-puesto/);
  await irA(com, 'Pedidos', true);
  await expect(com.getByRole('heading', { name: 'Pedidos de mis clientes' })).toBeVisible();
  await expect(com.getByText('Cliente: Cliente Pedidos e2e')).toBeVisible();
  // RB-01: solo ve lo de su puesto.
  await expect(com.getByText(e.palta.nombre)).toHaveCount(0);
  await cabeEnCelulares(com, 'Bandeja del comerciante');
  await captura(com, '08-bandeja');
  await com.getByRole('button', { name: 'Aceptar' }).click();
  await expect(com.getByText('No hay pedidos con ese estado.')).toBeVisible();
  await com.getByLabel('Estado').selectOption('ACEPTADO');
  await expect(com.getByRole('button', { name: 'Marcar listo' })).toBeVisible();

  // --- El cliente ve el estado por puesto ---
  await cli.reload({ waitUntil: 'domcontentloaded' });
  await expect(
    seccion(cli, e.a.tienda)
      .getByTestId('etiqueta-estado')
      .filter({ hasText: 'Pagado · en preparación' }),
  ).toBeVisible();
  await expect(
    seccion(cli, e.b.tienda).getByTestId('etiqueta-estado').filter({ hasText: 'En preparación' }),
  ).toBeVisible();
  await abrirMenu(cli);
  await cli.getByRole('dialog').getByRole('link', { name: 'Mis pedidos', exact: true }).click();
  await expect(cli.getByRole('heading', { name: 'Mis pedidos' })).toBeVisible();
  await cabeEnCelulares(cli, 'Mis pedidos');
  await captura(cli, '09-mis-pedidos');

  // --- El admin ve el listado de solo lectura ---
  const admin = await paginaNueva(browser);
  await ingresar(admin, ADMIN.email, ADMIN.password);
  await expect(admin).toHaveURL(/\/admin$/); // el inicio del admin es el dashboard (spec 010)
  await irA(admin, 'Pedidos', true);
  await expect(admin.getByRole('heading', { name: 'Pedidos' })).toBeVisible();
  await expect(admin.getByText('Cliente Pedidos e2e').first()).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Aceptar' })).toHaveCount(0);
  await cabeEnCelulares(admin, 'Pedidos del admin');
  await captura(admin, '10-admin-pedidos');

  await e.api.dispose();
});

test('SC-001 del listado de tiendas al detalle de un producto en 3 toques o menos', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await paginaNueva(browser);
  await contarToques(cli);
  await cli.goto('/', { waitUntil: 'domcontentloaded' });
  await cli.getByRole('link', { name: e.b.tienda }).first().click(); // toque 1: la tienda
  await cli.getByRole('link', { name: e.palta.nombre }).click(); // toque 2: el producto
  await expect(cli.getByRole('heading', { name: e.palta.nombre })).toBeVisible();
  expect(await leerToques(cli), 'toques del listado de tiendas al detalle').toBeLessThanOrEqual(3);
  await e.api.dispose();
});

test('un producto sin stock suficiente muestra el 409 con los productos afectados y no vacía el carrito', async ({
  browser,
}) => {
  const e = await prepararEscenario();
  const cli = await paginaNueva(browser);
  const mango = lineaGuardada(e.a, e.mango, {
    modoVenta: 'POR_KILO',
    precioCentimos: 400,
    cantidadMilesimas: 1000, // hay 0,500
  });
  const platano = lineaGuardada(e.a, e.platano, {
    modoVenta: 'POR_KILO',
    precioCentimos: 350,
    cantidadMilesimas: 250,
  });
  await precargarCarrito(cli, [platano, mango]);
  await ingresar(cli, e.cliente.email, CLAVE);
  await expect(cli).toHaveURL(/\/perfil$/);
  await cli.goto('/carrito', { waitUntil: 'domcontentloaded' });

  // La cotización del servidor responde 409 (hay 0,500 kg): solo el mango queda marcado y no se puede continuar.
  await expect(cli.getByRole('button', { name: 'Continuar' })).toBeDisabled();
  await expect(cli.getByTestId('resumen-total')).toHaveText('—');
  const filaMango = cli.locator(`li[data-producto="${e.mango.id}"]`);
  await expect(filaMango).toHaveAttribute('data-afectado', 'true');
  await expect(filaMango.getByText(/Solo hay 0,50 kg disponible/)).toBeVisible();
  await expect(cli.locator(`li[data-producto="${e.platano.id}"]`)).not.toHaveAttribute(
    'data-afectado',
    'true',
  );
  // El carrito no se vació, ni en pantalla ni en el navegador.
  await expect(cli.locator('li[data-producto]')).toHaveCount(2);
  const guardado = await cli.evaluate(() => window.localStorage.getItem('mercado.carrito.v1'));
  expect(JSON.parse(guardado!).lineas).toHaveLength(2);
  expect((await pedidosDelCliente(e)).items).toHaveLength(0);
  await cabeEnCelulares(cli, 'Carrito con 409');
  await captura(cli, '11-stock-insuficiente');

  // Se baja la cantidad a lo que hay (−0,25 dos veces): desaparece la marca y el pedido se crea.
  const menos = cli.getByRole('button', { name: `Quitar 0,25 kg de ${e.mango.nombre}` });
  await menos.click();
  await expect(filaMango).not.toHaveAttribute('data-afectado', 'true');
  await menos.click();
  await expect(cli.getByTestId('resumen-subtotal')).toHaveText('S/ 2.88');
  await expect(cli.getByRole('button', { name: 'Continuar' })).toBeEnabled();

  // Mientras se envía, el botón de confirmar queda deshabilitado y solo sale una petición.
  let peticiones = 0;
  await cli.route('**/api/v1/orders', async (route) => {
    if (route.request().method() === 'POST') {
      peticiones++;
      await new Promise((r) => setTimeout(r, 1500));
    }
    await route.continue();
  });
  await cli.getByRole('button', { name: 'Continuar' }).click();
  await cli.getByLabel('Dirección y referencia').fill(DIRECCION);
  await botonPagarEntrega(cli).click();
  await expect(cli.getByRole('button', { name: 'Enviando pedido…' })).toBeDisabled();
  await expect(cli).toHaveURL(/\/pedidos\/[0-9a-f-]{36}$/);
  expect(peticiones).toBe(1);
  const { items } = await pedidosDelCliente(e);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ totalCents: 288 });

  await e.api.dispose();
});
