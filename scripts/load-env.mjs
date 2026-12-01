#!/usr/bin/env node
// Entorno local de las pruebas de carga (tests/load). Multiplataforma (Windows/Linux/macOS).
//   node scripts/load-env.mjs up [--sin-semilla]   Docker (PostgreSQL+Redis) + migraciones + semilla + API compilada
//   node scripts/load-env.mjs api [--cache=on|off] reinicia solo la API (para comparar con y sin caché)
//   node scripts/load-env.mjs down [--volumes]     para la API y el Docker (--volumes borra los datos)
import { spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(RAIZ, '.env.load');
const COMPOSE = join(RAIZ, 'docker-compose.load.yml');
const RESULTADOS = join(RAIZ, 'tests', 'load', 'resultados');
const PID_FILE = join(RESULTADOS, 'api.pid');
const LOG_FILE = join(RESULTADOS, 'api.log');
const DIST = join(RAIZ, 'apps', 'api', 'dist');
const [, , comando, ...flags] = process.argv;

function ejecutar(cmd, args, opciones = {}) {
  const r = spawnSync(cmd, args, {
    cwd: RAIZ,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    ...opciones,
  });
  if (r.status !== 0) {
    console.error(`\n✗ Falló: ${cmd} ${args.join(' ')}`);
    process.exit(r.status ?? 1);
  }
}
const node = (script, extra = {}) =>
  ejecutar(process.execPath, [`--env-file=${ENV_FILE}`, join(DIST, 'scripts', script)], {
    shell: false,
    ...extra,
  });

function leerEnv() {
  const env = {};
  for (const linea of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(linea.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}

function detenerApi() {
  if (!existsSync(PID_FILE)) return;
  const pid = Number(readFileSync(PID_FILE, 'utf8'));
  try {
    process.kill(pid);
    console.log(`API detenida (pid ${pid}).`);
  } catch {
    /* ya no estaba viva */
  }
  rmSync(PID_FILE, { force: true });
}

async function esperarHealth(puerto, segundos = 60) {
  const limite = Date.now() + segundos * 1000;
  while (Date.now() < limite) {
    try {
      const r = await fetch(`http://127.0.0.1:${puerto}/health/ready`);
      if (r.ok) return true;
    } catch {
      /* aún arrancando */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

async function arrancarApi(cache) {
  detenerApi();
  mkdirSync(RESULTADOS, { recursive: true });
  const env = { ...process.env };
  if (cache) env.CATALOGO_CACHE = cache; // --env-file no sobrescribe lo que ya está en el entorno
  const log = openSync(LOG_FILE, 'w');
  const hijo = spawn(process.execPath, [`--env-file=${ENV_FILE}`, join(DIST, 'main.js')], {
    cwd: RAIZ,
    env,
    detached: true,
    stdio: ['ignore', log, log],
  });
  hijo.unref();
  writeFileSync(PID_FILE, String(hijo.pid));
  const { PORT = '4100', CATALOGO_CACHE = 'on' } = { ...leerEnv(), ...env };
  if (!(await esperarHealth(PORT))) {
    console.error(`✗ La API no respondió en /health/ready. Revisa ${LOG_FILE}`);
    process.exit(1);
  }
  console.log(
    `✓ API compilada (node dist/main.js) en http://localhost:${PORT} · CATALOGO_CACHE=${CATALOGO_CACHE} · pid ${hijo.pid}`,
  );
  console.log(`  Log: ${LOG_FILE}`);
}

function exigirEnv() {
  if (!existsSync(ENV_FILE)) {
    copyFileSync(join(RAIZ, '.env.load.example'), ENV_FILE);
    console.log('Creado .env.load desde .env.load.example (ignorado por git).');
  }
}

if (comando === 'up') {
  exigirEnv();
  console.log('1/5 Docker: PostgreSQL 17 (54330) y Redis 7 (63800)…');
  ejecutar('docker', ['compose', '-f', COMPOSE, 'up', '-d', '--wait']);
  console.log('2/5 Compilando @mercado/shared y la API…');
  ejecutar('pnpm', ['--filter', '@mercado/shared', 'build']);
  ejecutar('pnpm', ['--filter', 'api', 'build']);
  if (!flags.includes('--sin-semilla')) {
    console.log(
      '3/5 Migraciones (supabase/migrations) y semilla (~20 puestos, ~300 productos, 1 cliente)…',
    );
    for (const s of [
      'migrar-local',
      'seed-admin-local',
      'seed-mercado-local',
      'seed-catalogo-local',
      'seed-pedidos-local',
      'seed-carga-local',
    ]) {
      node(`${s}.js`);
    }
  }
  console.log('4/5 Arrancando la API compilada…');
  await arrancarApi();
  console.log('5/5 Listo. Ejemplo: pnpm load:smoke');
} else if (comando === 'api') {
  exigirEnv();
  const cache = flags.find((f) => f.startsWith('--cache='))?.split('=')[1];
  if (cache && !['on', 'off'].includes(cache)) {
    console.error('--cache debe ser on u off');
    process.exit(1);
  }
  await arrancarApi(cache);
} else if (comando === 'down') {
  detenerApi();
  ejecutar('docker', [
    'compose',
    '-f',
    COMPOSE,
    'down',
    ...(flags.includes('--volumes') ? ['-v'] : []),
  ]);
} else {
  console.error(
    'Uso: node scripts/load-env.mjs up [--sin-semilla] | api [--cache=on|off] | down [--volumes]',
  );
  process.exit(1);
}
