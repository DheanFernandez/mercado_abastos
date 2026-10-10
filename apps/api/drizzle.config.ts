import { defineConfig } from 'drizzle-kit';

// drizzle-kit solo GENERA el SQL (ver ADR-006). Las migraciones se aplican con Supabase CLI.
// `generate` compara el esquema con los snapshots de supabase/migrations/meta, sin conectarse a la BD.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: '../../supabase/migrations',
  // Prefijo de marca de tiempo (YYYYMMDDHHmmss_nombre.sql) que espera Supabase CLI.
  migrations: { prefix: 'supabase' },
  strict: true,
  verbose: true,
});
