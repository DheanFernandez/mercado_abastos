import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { LoggerSeguro } from '../common/logging/logger-seguro.js';
import { redactSecrets } from '../common/redact.js';
import { exigirBdLocal } from './entorno-local.js';
import { sembrarCatalogo } from './sembrar-catalogo.js';

// `pnpm dev:seed-catalog`: categorías y productos de demostración (Frutas, FRU-01 y FRU-02) en el
// Docker de desarrollo (spec 003, T047). Se niega a ejecutarse si DATABASE_URL no es local, así que estos
// datos nunca llegan a Supabase. Requiere `pnpm dev:seed-admin` y `pnpm dev:seed-market`.
exigirBdLocal('dev:seed-catalog');
const EMAIL_ADMIN = process.env.SEED_ADMIN_EMAIL ?? 'admin@mercado.local';

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: new LoggerSeguro({ logLevels: ['error', 'warn'] }),
});
try {
  const r = await sembrarCatalogo(app, { emailAdmin: EMAIL_ADMIN, salida: (l) => console.log(l) });
  console.log(
    `Catálogo local: ${r.categoriasCreadas} categorías y ${r.productosCreados} productos nuevos ` +
      `(${r.totalProductos} productos en FRU-01 y FRU-02).`,
  );
} catch (error) {
  console.error(
    'No se pudo sembrar el catálogo local. ' +
      redactSecrets(error instanceof Error ? error.message || error.name : String(error)),
  );
  process.exitCode = 1;
} finally {
  await app.close();
}
