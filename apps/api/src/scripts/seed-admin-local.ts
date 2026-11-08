import { redactSecrets } from '../common/redact.js';
import { exigirBdLocal } from './entorno-local.js';
import { ErrorSemilla, sembrarAdmin } from './sembrar-admin.js';

// `pnpm dev:seed-admin`: el admin inicial (FR-023) en el Docker de desarrollo, con datos de prueba
// por defecto. Se niega a ejecutarse si DATABASE_URL no es local, así que estos valores nunca
// llegan a Supabase. Las SEED_ADMIN_* definidas en la terminal tienen prioridad.
const CONTRASENA_LOCAL = 'admin-local-123';
exigirBdLocal('dev:seed-admin');
const env = {
  SEED_ADMIN_EMAIL: 'admin@mercado.local',
  SEED_ADMIN_NAME: 'Admin local',
  SEED_ADMIN_PHONE: '987654321',
  SEED_ADMIN_PASSWORD: CONTRASENA_LOCAL,
  ...process.env,
};

try {
  await sembrarAdmin({ env, salida: (linea) => console.log(linea) });
  if (env.SEED_ADMIN_PASSWORD === CONTRASENA_LOCAL) {
    console.log(`Contraseña local por defecto: ${CONTRASENA_LOCAL} (solo para el Docker local).`);
  }
} catch (error) {
  const mensaje =
    error instanceof ErrorSemilla
      ? error.message
      : redactSecrets(error instanceof Error ? error.message || error.name : String(error));
  console.error(`No se pudo crear el admin local. ${mensaje}`);
  process.exitCode = 1;
}
