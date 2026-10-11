import { defineConfig } from 'vitest/config';
import { testEnv } from './test/setup/test-env.js';

export default defineConfig({
  // Resuelve los alias de paths declarados en tsconfig.json.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Crea la BD de pruebas y aplica supabase/migrations (requiere pnpm test:infra:up).
    globalSetup: ['./test/setup/global-setup.ts'],
    env: testEnv,
    // Los archivos comparten la misma BD y el mismo Redis: se ejecutan uno tras otro.
    fileParallelism: false,
    hookTimeout: 30_000,
  },
});
