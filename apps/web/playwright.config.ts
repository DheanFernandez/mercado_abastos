import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

/**
 * Pruebas de navegador (móvil 375 px). NO levanta nada: necesitan la infraestructura de desarrollo, la API
 * y la web ya en marcha (`pnpm dev:infra:up`, `pnpm dev:db:migrate`, `pnpm dev:seed-admin` y `pnpm dev`).
 * Cada escenario de pedidos activa 2 comerciantes y el límite por IP de enlaces (AUTH_RL_REGISTRO, 5/hora, y AUTH_RL_LOGIN, 20/15 min) se agotan:
 * en `apps/api/.env` local sube `AUTH_RL_REGISTRO=200/3600` y `AUTH_RL_LOGIN=500/900` y vacía Redis si ya saltó el 429.
 * Leen los enlaces de los correos de `apps/api/.correos` (buzón local, FR-042). Aún no están en el CI.
 */
export default defineConfig({
  testDir: './e2e',
  // El pago con Mercado Pago (simulado) tiene su propia configuración y su propio entorno: playwright.pagos.config.ts.
  testIgnore: ['pago-mercadopago.spec.ts', 'entrega-repartidor.spec.ts'],
  // Fuera del repo: Turbopack vigila todo el monorepo y, si los resultados se escriben dentro, recarga la página
  // en bucle (y cada recarga gasta el límite de refresh por IP).
  outputDir: path.join(os.tmpdir(), 'mercado-playwright'),
  timeout: 90_000,
  // next dev compila cada pantalla la primera vez que se abre.
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.WEB_URL ?? 'http://localhost:3000',
    viewport: { width: 375, height: 812 },
    trace: 'retain-on-failure',
  },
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
