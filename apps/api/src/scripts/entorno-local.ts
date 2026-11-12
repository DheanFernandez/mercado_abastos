import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { esBdLocal } from '../database/migraciones.js';

/** supabase/migrations, resuelto desde dist/scripts/ (sin depender del directorio actual). */
export const DIRECTORIO_MIGRACIONES = fileURLToPath(
  new URL('../../../../supabase/migrations/', import.meta.url),
);

/**
 * Carga apps/api/.env (sin sobrescribir lo que ya esté en el entorno) y exige que DATABASE_URL
 * apunte al Docker local. Si no, termina el proceso con código 1: estos scripts nunca tocan Supabase.
 */
export function exigirBdLocal(script: string): string {
  const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.DATABASE_URL;
  if (!url || !esBdLocal(url)) {
    console.error(
      `${script}: DATABASE_URL no apunta a 127.0.0.1/localhost. Este script es solo para el ` +
        'Docker de desarrollo; en Supabase usa "supabase db push" o "pnpm db:seed-admin" ' +
        '(ver docs/despliegue.md).',
    );
    process.exit(1);
  }
  return url;
}
