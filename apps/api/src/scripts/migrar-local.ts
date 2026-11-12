import postgres from 'postgres';
import { redactSecrets } from '../common/redact.js';
import { aplicarMigraciones } from '../database/migraciones.js';
import { DIRECTORIO_MIGRACIONES, exigirBdLocal } from './entorno-local.js';

// `pnpm dev:db:migrate`: aplica supabase/migrations al PostgreSQL de docker-compose.dev.yml con el
// mismo código que el globalSetup de las e2e. Se niega a ejecutarse contra una BD que no sea local.
const url = exigirBdLocal('dev:db:migrate');
const db = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
try {
  const aplicadas = await aplicarMigraciones(db, DIRECTORIO_MIGRACIONES);
  console.log(
    aplicadas.length === 0
      ? 'La BD local ya está al día: no hay migraciones pendientes.'
      : `Migraciones aplicadas:\n${aplicadas.map((a) => `  - ${a}`).join('\n')}`,
  );
} catch (error) {
  console.error(
    '¿Está levantado el Docker (pnpm dev:infra:up)? ' +
      redactSecrets(error instanceof Error ? error.message || error.name : String(error)),
  );
  process.exitCode = 1;
} finally {
  await db.end();
}
