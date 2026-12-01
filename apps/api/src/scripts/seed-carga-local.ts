import postgres from 'postgres';
import { redactSecrets } from '../common/redact.js';
import { exigirBdLocal } from './entorno-local.js';
import { sembrarCarga } from './sembrar-carga.js';

// `pnpm load:env:up` lo ejecuta tras dev:seed-admin/market/catalog/orders: deja ~20 puestos visibles y
// ~300 productos activos para las pruebas k6 (tests/load). Se niega a ejecutarse si DATABASE_URL no es local.
const url = exigirBdLocal('seed-carga-local');
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const r = await sembrarCarga(sql, { puestos: 20, productos: 300 });
  console.log(
    `Carga local: ${r.puestosVisibles} puestos visibles, ${r.productosActivos} productos activos ` +
      `(${r.productosNuevos} nuevos).`,
  );
} catch (error) {
  console.error(
    'No se pudo sembrar los datos de carga. ' +
      redactSecrets(error instanceof Error ? error.message || error.name : String(error)),
  );
  process.exitCode = 1;
} finally {
  await sql.end();
}
