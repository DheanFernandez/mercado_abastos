import { test, type Browser, type Page } from '@playwright/test';
import path from 'node:path';
import { ingresar, sinHmr } from '../e2e/helpers';
import {
  CLAVE,
  DIRECCION,
  lineaGuardada,
  precargarCarrito,
  prepararEscenario,
  sinIndicadorDev,
} from '../e2e/pedidos-helpers';

// Spec 011 (T092): inicio, catálogo, carrito, ticket y Mis pedidos a 360, 768 y 1280 px. Solo fotografía.
const DESTINO = path.resolve(__dirname, '../../../docs/evidencias/011');
const VISTAS = [
  { nombre: '360', ancho: 360, alto: 780 },
  { nombre: '768', ancho: 768, alto: 1024 },
  { nombre: '1280', ancho: 1280, alto: 800 },
] as const;

async function nueva(browser: Browser, ancho: number, alto: number): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto } });
  await sinHmr(ctx);
  const page = await ctx.newPage();
  await sinIndicadorDev(page);
  return page;
}

async function foto(page: Page, vista: string, nombre: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(DESTINO, `${nombre}-${vista}.png`), fullPage: true });
}

test('capturas de la spec 011', async ({ browser }) => {
  const e = await prepararEscenario();
  const r = await e.api.post('/api/v1/orders', {
    headers: { Authorization: `Bearer ${e.cliente.token}`, 'Idempotency-Key': crypto.randomUUID() },
    data: {
      items: [
        { productId: e.platano.id, quantity: '2.000' },
        { productId: e.palta.id, quantity: '3' },
      ],
      address: DIRECCION,
    },
  });
  const pedido = (await r.json()) as { id: string };

  for (const v of VISTAS) {
    const anon = await nueva(browser, v.ancho, v.alto);
    await anon.goto('/', { waitUntil: 'domcontentloaded' });
    await foto(anon, v.nombre, 'inicio');
    await anon.goto('/catalogo', { waitUntil: 'domcontentloaded' });
    await foto(anon, v.nombre, 'catalogo');
    await anon.context().close();

    const cli = await nueva(browser, v.ancho, v.alto);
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
    await cli.getByTestId('nav-carrito').filter({ visible: true }).first().click();
    await cli
      .getByTestId('resumen-total')
      .filter({ hasText: /S\/ \d/ })
      .waitFor();
    await foto(cli, v.nombre, 'carrito');
    await cli.goto(`/pedidos/${pedido.id}`, { waitUntil: 'domcontentloaded' });
    await cli.getByTestId('ticket-codigo').filter({ visible: true }).waitFor();
    await foto(cli, v.nombre, 'ticket');
    await cli.goto('/pedidos', { waitUntil: 'domcontentloaded' });
    await cli.getByTestId('fila-pedido').first().waitFor();
    await foto(cli, v.nombre, 'mis-pedidos');
    await cli.context().close();
  }
});
