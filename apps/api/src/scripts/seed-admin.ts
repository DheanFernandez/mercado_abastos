import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { redactSecrets } from '../common/redact.js';
import { ConfigValidationError } from '../config/env.schema.js';
import { ErrorSemilla, sembrarAdmin } from './sembrar-admin.js';

// Script del admin inicial (FR-023): `pnpm db:seed-admin` desde la raíz. Igual que main.ts, en local
// carga apps/api/.env sin sobrescribir las variables que ya existen; así, una DATABASE_URL o
// SEED_ADMIN_* puestas en la terminal tienen prioridad.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

try {
  await sembrarAdmin({ env: process.env, salida: (linea) => console.log(linea) });
} catch (error) {
  // Sin la traza: podría incluir datos de la conexión. Los mensajes de configuración solo nombran
  // variables, y cualquier otro se redacta.
  const mensaje =
    error instanceof ErrorSemilla || error instanceof ConfigValidationError
      ? error.message
      : redactSecrets(error instanceof Error ? error.message || error.name : String(error));
  console.error(`No se pudo crear el admin inicial. ${mensaje}`);
  process.exitCode = 1;
}
