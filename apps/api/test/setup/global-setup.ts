import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { aplicarMigraciones } from '../../src/database/migraciones.js';
import { PG_ADMIN_URL, TEST_DB_NAME, testEnv } from './test-env.js';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../../../supabase/migrations/', import.meta.url));

/**
 * Crea una base de datos de pruebas vacía y le aplica, en orden, los mismos archivos
 * `supabase/migrations/*.sql` que aplica Supabase CLI. Se ejecuta una vez por `test:e2e`.
 */
export default async function globalSetup(): Promise<void> {
  const admin = postgres(PG_ADMIN_URL, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    await admin`select 1`;
  } catch (error) {
    await admin.end();
    throw new Error(
      `No se puede conectar con el PostgreSQL de pruebas. Levántalo con "pnpm test:infra:up". ` +
        `(${error instanceof Error ? error.message || error.name : String(error)})`,
    );
  }
  try {
    await admin.unsafe(`drop database if exists ${TEST_DB_NAME} with (force)`);
    await admin.unsafe(`create database ${TEST_DB_NAME}`);
  } finally {
    await admin.end();
  }

  // El mismo código que `pnpm dev:db:migrate` aplica al Docker de desarrollo.
  const db = postgres(testEnv.DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    await aplicarMigraciones(db, MIGRATIONS_DIR);
  } finally {
    await db.end();
  }
}
