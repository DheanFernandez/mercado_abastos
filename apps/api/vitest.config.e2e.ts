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
    // Las pruebas de integración hablan con PostgreSQL y Redis de Docker; las de concurrencia repiten 20 veces y las
    // semillas recorren cientos de filas: 5 s dejaba un margen mínimo y fallaban solo en la corrida completa
    // (causa: tiempo, no datos compartidos). Una prueba que de verdad se cuelga sigue fallando, a los 30 s.
    testTimeout: 30_000,
  },
});
