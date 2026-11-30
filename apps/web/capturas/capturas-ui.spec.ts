import { test, type Browser, type Page } from '@playwright/test';
import path from 'node:path';
import { ADMIN, ingresar, sinHmr } from '../e2e/helpers';
import {
  CLAVE,
  crearRepartidor,
  lineaGuardada,
  precargarCarrito,
  prepararEscenario,
  sinIndicadorDev,
} from '../e2e/pedidos-helpers';

// Solo hace capturas: no comprueba nada. Los datos se preparan por la API; lo fotografiado es la pantalla.

const SUBCARPETA = process.env.CAPTURAS_DIR ?? 'despues';
const DESTINO = path.resolve(
  __dirname,
  process.env.CAPTURAS_RUTA ?? `../../../docs/evidencias/ui/${SUBCARPETA}`,
);
const VISTAS = [
  { nombre: '375', ancho: 375, alto: 812 },
  { nombre: 'escritorio', ancho: 1280, alto: 800 },
] as const;

async function contexto(browser: Browser, ancho: number, alto: number) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto } });
  await sinHmr(ctx);
  const page = await ctx.newPage();
  await sinIndicadorDev(page);
  return page;
}

async function foto(page: Page, vista: string, rol: string, nombre: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(DESTINO, `${vista}-${rol}-${nombre}.png`),
    fullPage: true,
  });
}

async function recorrer(page: Page, vista: string, rol: string, rutas: [string, string][]) {
  for (const [nombre, ruta] of rutas) {
    await page.goto(ruta, { waitUntil: 'domcontentloaded' });
    await foto(page, vista, rol, nombre);
  }
}

test('capturas de todas las pantallas por rol', async ({ browser }) => {
  const e = await prepararEscenario();
  const repartidor = await crearRepartidor(e.api);

  for (const v of VISTAS) {
    // Público (anónimo)
    const anon = await contexto(browser, v.ancho, v.alto);
    await recorrer(anon, v.nombre, 'publico', [
      ['inicio', '/'],
      ['buscar', '/buscar?q=pl'],
      ['tienda', `/tienda/${e.a.id}`],
      ['producto', `/producto/${e.platano.id}`],
      ['ingresar', '/ingresar'],
      ['registro', '/registro'],
      ['recuperar', '/recuperar'],
      ['carrito-vacio', '/carrito'],
    ]);
    await anon.context().close();

    // Cliente
    const cli = await contexto(browser, v.ancho, v.alto);
    await precargarCarrito(cli, [
      lineaGuardada(e.a, e.platano, {
        modoVenta: 'POR_KILO',
        precioCentimos: 350,
        cantidadMilesimas: 2000,
      }),
      lineaGuardada(e.b, e.palta, {
        modoVenta: 'POR_UNIDAD',
        precioCentimos: 200,
        cantidadMilesimas: 3000,
      }),
    ]);
    await ingresar(cli, e.cliente.email, CLAVE);
    await cli.waitForURL((u) => !u.pathname.startsWith('/ingresar'));
    await recorrer(cli, v.nombre, 'cliente', [
      ['inicio', '/'],
      ['carrito-checkout', '/carrito'],
      ['pedidos', '/pedidos'],
      ['perfil', '/perfil'],
    ]);
    // Paso de confirmación: aquí aparece el campo "Dirección y referencia".
    await cli.goto('/carrito', { waitUntil: 'domcontentloaded' });
    await cli.getByRole('button', { name: 'Confirmar pedido' }).click();
    await cli.getByLabel('Dirección y referencia').fill('Jr. Los Olivos 123, casa verde');
    await foto(cli, v.nombre, 'cliente', 'carrito-direccion');
    await cli.context().close();

    // Comerciante
    const com = await contexto(browser, v.ancho, v.alto);
    await ingresar(com, e.a.comerciante.email, CLAVE);
    await com.waitForURL((u) => !u.pathname.startsWith('/ingresar'));
    await recorrer(com, v.nombre, 'comerciante', [
      ['mi-puesto', '/mi-puesto'],
      ['puesto', `/mi-puesto/${e.a.id}`],
      ['productos', `/mi-puesto/${e.a.id}/productos`],
      ['producto-nuevo', `/mi-puesto/${e.a.id}/productos/nuevo`],
      ['producto-editar', `/mi-puesto/${e.a.id}/productos/${e.platano.id}`],
      ['pedidos', '/mi-puesto/pedidos'],
    ]);
    await com.context().close();

    // Repartidor
    const rep = await contexto(browser, v.ancho, v.alto);
    await ingresar(rep, repartidor.email, CLAVE);
    await rep.waitForURL((u) => !u.pathname.startsWith('/ingresar'));
    await recorrer(rep, v.nombre, 'repartidor', [
      ['mis-entregas', '/entregas'],
      ['disponibles', '/entregas/disponibles'],
      ['perfil', '/perfil'],
    ]);
    await rep.context().close();

    // Admin
    const adm = await contexto(browser, v.ancho, v.alto);
    await ingresar(adm, ADMIN.email, ADMIN.password);
    await adm.waitForURL((u) => !u.pathname.startsWith('/ingresar'));
    await recorrer(adm, v.nombre, 'admin', [
      ['puestos', '/admin/puestos'],
      ['puesto-nuevo', '/admin/puestos/nuevo'],
      ['puesto', `/admin/puestos/${e.a.id}`],
      ['sectores', '/admin/sectores'],
      ['categorias', '/admin/categorias'],
      ['usuarios', '/admin/usuarios'],
      ['usuario-nuevo', '/admin/usuarios/nuevo'],
      ['usuario', `/admin/usuarios/${repartidor.id}`],
      ['pedidos', '/admin/pedidos'],
      ['reembolsos', '/admin/reembolsos'],
      ['resumen', '/admin/resumen'],
    ]);
    await adm.context().close();
  }
});
