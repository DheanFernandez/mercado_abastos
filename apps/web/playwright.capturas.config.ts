import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

/**
 * Capturas de pantalla de todas las vistas por rol (375 px y escritorio) para la evidencia visual.
 * Necesita la API y la web en marcha (igual que playwright.config.ts). `CAPTURAS_DIR=antes|despues`
 * elige la subcarpeta de docs/evidencias/ui/. Uso: `pnpm --filter web capturas:ui`.
 */
export default defineConfig({
  testDir: './capturas',
  outputDir: path.join(os.tmpdir(), 'mercado-playwright-capturas'),
  timeout: 300_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: 'list',
  use: { baseURL: process.env.WEB_URL ?? 'http://localhost:3000', ...devices['Desktop Chrome'] },
});
