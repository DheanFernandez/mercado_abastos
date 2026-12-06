import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

/**
 * Pruebas de navegador (móvil 375 px). Levantan la API (4000) y la web (3000) de desarrollo ellas mismas, con
 * `MP_MODO=deshabilitado`: así no dependen de si tu `apps/api/.env` tiene Mercado Pago configurado (con él, el
 * checkout redirigiría a sandbox.mercadopago.com.pe). El pago con Mercado Pago simulado tiene su propia configuración
 * (`playwright.pagos.config.ts`).
 *
 * Requisitos: `pnpm dev:infra:up`, `pnpm dev:db:migrate`, `pnpm dev:seed-admin`, y NO tener `pnpm dev` en marcha
 * (usarían los mismos puertos). Cada escenario de pedidos activa 2 comerciantes y el límite por IP de enlaces
 * (AUTH_RL_REGISTRO, 5/hora, y AUTH_RL_LOGIN, 20/15 min) se agotan: en `apps/api/.env` local sube
 * `AUTH_RL_REGISTRO=200/3600` y `AUTH_RL_LOGIN=500/900` y vacía Redis si ya saltó el 429.
 * Leen los enlaces de los correos de `apps/api/.correos` (buzón local, FR-042). Aún no están en el CI.
 */
export default defineConfig({
  testDir: './e2e',
  // Las pruebas dejan usuarios, puestos y productos con nombre de prueba en la BD local: se borran al terminar.
  globalTeardown: './e2e/limpiar-pruebas.ts',
  // El pago con Mercado Pago (simulado) tiene su propia configuración y su propio entorno: playwright.pagos.config.ts.
  testIgnore: [
    'pago-mercadopago.spec.ts',
    'entrega-repartidor.spec.ts',
    'rediseno-carrito.spec.ts',
    'rediseno-cliente.spec.ts',
    'rediseno-mis-pedidos.spec.ts',
    'rediseno-roles.spec.ts',
  ],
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
  // `loadEnvFile` de la API no sobrescribe variables ya definidas: este MP_MODO manda sobre el `.env`.
  webServer: [
    {
      command: 'pnpm exec nest build && node dist/main.js',
      cwd: '../api',
      url: 'http://127.0.0.1:4000/health/ready',
      timeout: 240_000,
      reuseExistingServer: false,
      // Límites altos: cada ejecución crea decenas de cuentas y pide enlaces desde la misma IP (no dependen del .env).
      env: {
        MP_MODO: 'deshabilitado',
        AUTH_RL_REGISTRO: '1000/3600',
        AUTH_RL_LOGIN: '1000/900',
        AUTH_RL_RECUPERACION: '1000/3600',
        AUTH_RL_TOKEN: '1000/3600',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'pnpm exec next dev -p 3000',
      url: 'http://localhost:3000',
      timeout: 240_000,
      reuseExistingServer: false,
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
