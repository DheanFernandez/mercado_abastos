import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Al terminar las e2e del navegador borra de la BD local lo que crearon (usuarios `e2e-*`, sectores «Sector A…», categorías
 * «Frutas e2e/pedidos …», sus puestos, productos y pedidos), por patrón de nombre y sin tocar la semilla. Es el mismo
 * script de `pnpm dev:db:clean-tests`; la API ya está compilada porque el `webServer` hace `nest build`.
 */
export default function limpiarPruebas() {
  const script = path.resolve(__dirname, '../../api/dist/scripts/limpiar-pruebas-local.js');
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  console.log(r.stdout.trim() || r.stderr.trim());
}
