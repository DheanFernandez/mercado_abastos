import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { LoggerSeguro } from '../common/logging/logger-seguro.js';
import { redactSecrets } from '../common/redact.js';
import { exigirBdLocal } from './entorno-local.js';
import {
  COMERCIANTES_SEMILLA,
  CONTRASENA_COMERCIANTES_LOCAL,
  sembrarMercado,
} from './sembrar-mercado.js';

// `pnpm dev:seed-market`: sectores, 200 puestos y comerciantes de demostración en el Docker de
// desarrollo (T070). Se niega a ejecutarse si DATABASE_URL no es local, así que estos datos y la
// contraseña conocida nunca llegan a Supabase. Requiere el admin local (`pnpm dev:seed-admin`).
exigirBdLocal('dev:seed-market');
const EMAIL_ADMIN = process.env.SEED_ADMIN_EMAIL ?? 'admin@mercado.local';

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: new LoggerSeguro({ logLevels: ['error', 'warn'] }),
});
try {
  const r = await sembrarMercado(app, { emailAdmin: EMAIL_ADMIN, salida: (l) => console.log(l) });
  console.log(
    `Mercado local: ${r.sectoresCreados} sectores, ${r.puestosCreados} puestos, ` +
      `${r.comerciantesCreados} comerciantes y ${r.asociaciones} asociaciones nuevos ` +
      `(${r.totalPuestos} puestos en total).`,
  );
  console.log(
    `Comerciantes: ${COMERCIANTES_SEMILLA.map((c) => c.email).join(', ')}. ` +
      `Contraseña local: ${CONTRASENA_COMERCIANTES_LOCAL} (solo para el Docker local).`,
  );
} catch (error) {
  console.error(
    'No se pudo sembrar el mercado local. ' +
      redactSecrets(error instanceof Error ? error.message || error.name : String(error)),
  );
  process.exitCode = 1;
} finally {
  await app.close();
}
