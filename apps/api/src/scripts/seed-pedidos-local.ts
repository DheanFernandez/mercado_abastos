import { NestFactory } from '@nestjs/core';
import postgres from 'postgres';
import { AppModule } from '../app.module.js';
import { LoggerSeguro } from '../common/logging/logger-seguro.js';
import { redactSecrets } from '../common/redact.js';
import { exigirBdLocal } from './entorno-local.js';
import {
  CONTRASENA_CLIENTE_LOCAL,
  EMAIL_CLIENTE_LOCAL,
  sembrarPedidos,
  sembrarVolumen,
} from './sembrar-pedidos.js';

// `pnpm dev:seed-orders`: cliente de demostración, stock inicial de FRU-01 y FRU-02 y productos de un segundo
// comerciante (ABA-01) en el Docker de desarrollo (specs 005+006, T055). Con `--volumen` deja ~200 puestos
// visibles y ~5 000 productos para medir SC-007 (T055a). Se niega a ejecutarse si DATABASE_URL no es local,
// así que estos datos y la contraseña conocida nunca llegan a Supabase. Requiere `dev:seed-admin`,
// `dev:seed-market` y `dev:seed-catalog`.
const url = exigirBdLocal('dev:seed-orders');
const EMAIL_ADMIN = process.env.SEED_ADMIN_EMAIL ?? 'admin@mercado.local';
const conVolumen = process.argv.includes('--volumen');

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: new LoggerSeguro({ logLevels: ['error', 'warn'] }),
});
try {
  const r = await sembrarPedidos(app, { emailAdmin: EMAIL_ADMIN, salida: (l) => console.log(l) });
  console.log(
    `Pedidos local: cliente ${r.clienteCreado ? 'creado' : 'ya existía'}, ` +
      `${r.stockRepuesto} productos repuestos y ${r.productosCreados} productos nuevos en ABA-01.`,
  );
  console.log(
    `Cliente: ${EMAIL_CLIENTE_LOCAL}. Contraseña local: ${CONTRASENA_CLIENTE_LOCAL} (solo para el Docker local).`,
  );
  if (conVolumen) {
    const sql = postgres(url, { max: 1, onnotice: () => {} });
    try {
      const v = await sembrarVolumen(sql, { puestos: 200, productos: 5000 });
      console.log(
        `Volumen (SC-007): ${v.puestosVisibles} puestos visibles y ${v.productosTotales} productos.`,
      );
    } finally {
      await sql.end();
    }
  }
} catch (error) {
  console.error(
    'No se pudo sembrar los pedidos locales. ' +
      redactSecrets(error instanceof Error ? error.message || error.name : String(error)),
  );
  process.exitCode = 1;
} finally {
  await app.close();
}
