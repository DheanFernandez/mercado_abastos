import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resuelve los alias de paths declarados en tsconfig.json.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
  },
});
