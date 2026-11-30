// Genera los PNG de la PWA desde public/icons/*.svg con Chromium de Playwright.
// Uso: node apps/web/scripts/generar-iconos.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const carpeta = join(dirname(fileURLToPath(import.meta.url)), '../public/icons');
const salidas = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon.svg', 'apple-touch-icon.png', 180],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
];
const navegador = await chromium.launch();
for (const [origen, destino, lado] of salidas) {
  const pagina = await navegador.newPage({ viewport: { width: lado, height: lado } });
  const svg = readFileSync(join(carpeta, origen), 'utf-8');
  await pagina.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${lado}px;height:${lado}px}</style>${svg}`,
  );
  await pagina.screenshot({ path: join(carpeta, destino), omitBackground: true });
  await pagina.close();
}
await navegador.close();
