#!/usr/bin/env node
// Ejecuta un script de tests/load con k6 pasando las variables de .env.load (K6_EMAIL, K6_PASSWORD, PORT).
//   node scripts/load-k6.mjs <script> [-e CLAVE=valor ...]     p. ej.: node scripts/load-k6.mjs flujo-cliente
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const [, , script, ...extra] = process.argv;
if (!script) {
  console.error(
    'Uso: node scripts/load-k6.mjs <smoke|carga-catalogo|flujo-cliente> [-e CLAVE=valor ...]',
  );
  process.exit(1);
}
const env = {};
const archivo = join(RAIZ, '.env.load');
if (existsSync(archivo)) {
  for (const linea of readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(linea.trim());
    if (m) env[m[1]] = m[2];
  }
}
const args = ['run'];
for (const clave of ['K6_EMAIL', 'K6_PASSWORD'])
  if (env[clave]) args.push('-e', `${clave}=${env[clave]}`);
if (!extra.some((a) => a.startsWith('BASE_URL=')))
  args.push('-e', `BASE_URL=http://localhost:${env.PORT ?? '4100'}`);
args.push(...extra, join('tests', 'load', `${script}.js`));
const r = spawnSync('k6', args, {
  cwd: RAIZ,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
process.exit(r.status ?? 1);
