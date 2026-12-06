import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

/**
 * Pruebas de navegador del PAGO con Mercado Pago (spec 008, Bloque C), a 375 px y con Mercado Pago SIMULADO.
 * A diferencia de `playwright.config.ts` (que necesita `pnpm dev` en marcha), esta configuración levanta SU PROPIO
 * entorno aislado y desechable:
 *
 *  - la API de pruebas (`servidor-e2e-pagos`, puerto 4100): la API real con el pago habilitado pero con la pasarela
 *    en memoria y un panel `/__sim/*` para aprobar, rechazar o vencer pagos; base propia `mercado_e2e_pagos` en el
 *    PostgreSQL de pruebas (requiere `pnpm test:infra:up`);
 *  - la web de producción (`next start`, puerto 3100) apuntando a esa API.
 *
 * Antes hay que compilar: `pnpm test:web:e2e:pagos` (en la raíz) lo hace todo. No toca ni la API ni la web de
 * desarrollo (puertos 4000 y 3000).
 */
const WEB = 'http://localhost:3100';
process.env.WEB_URL = WEB; // lo leen las ayudas de pedidos-helpers.ts
process.env.E2E_API_URL = 'http://127.0.0.1:4100';

export default defineConfig({
  testDir: './e2e',
  // La entrega del repartidor (spec 009) necesita un pedido PAGADO: se prueba aquí, con el pago simulado.
  testMatch: [
    'pago-mercadopago.spec.ts',
    'entrega-repartidor.spec.ts',
    'rediseno-carrito.spec.ts',
    'rediseno-cliente.spec.ts',
    'rediseno-mis-pedidos.spec.ts',
    'rediseno-roles.spec.ts',
  ],
  outputDir: path.join(os.tmpdir(), 'mercado-playwright-pagos'),
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: WEB, viewport: { width: 375, height: 812 }, trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'node ../api/dist/scripts/servidor-e2e-pagos.js',
      url: 'http://127.0.0.1:4100/health',
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'pnpm exec next start -p 3100',
      url: WEB,
      timeout: 120_000,
      reuseExistingServer: false,
      env: { API_ORIGIN: 'http://127.0.0.1:4100' },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
  projects: [
    {
      name: 'movil-375',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
