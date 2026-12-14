#!/usr/bin/env node
// API compilada en CLUSTER (node:cluster) para las pruebas de carga LOCALES (spec 013). No se usa en Render.
//   node scripts/load-cluster.mjs            para la API que haya (api.pid) y arranca N workers en PORT (4100)
//   API_WORKERS=6 node scripts/load-cluster.mjs
//   API_CLUSTER_POLICY=none|rr               reparto de conexiones (por defecto rr; en Windows Node usa none)
// Cada worker es un `node dist/main.js` completo con su propio pool de PostgreSQL (DB_POOL_MAX, 10 por defecto):
// workers × pool debe quedar por debajo de max_connections (100) con margen → como mucho ~80.
// Escribe tests/load/resultados/api.pid (pid del primario) y api.info.json (workers, pids, política, variables).
// `node scripts/load-env.mjs api|down` lo detiene igual que a la API de un proceso (mata el primario y los
// workers salen solos al perder el canal IPC).
import cluster from 'node:cluster';
import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(RAIZ, '.env.load');
const RESULTADOS = join(RAIZ, 'tests', 'load', 'resultados');
const PID_FILE = join(RESULTADOS, 'api.pid');
const INFO_FILE = join(RESULTADOS, 'api.info.json');
const LOG_FILE = join(RESULTADOS, 'api.log');
const MAIN = join(RAIZ, 'apps', 'api', 'dist', 'main.js');

function leerEnv() {
  const env = {};
  if (!existsSync(ENV_FILE)) return env;
  for (const linea of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(linea.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}
const config = { ...leerEnv(), ...process.env };
const WORKERS = Number(config.API_WORKERS ?? 4);
const POLITICA = (config.API_CLUSTER_POLICY ?? 'rr').toLowerCase();
const POOL = Number(config.DB_POOL_MAX ?? 10);
const PORT = config.PORT ?? '4100';

// ---------------- Primario (proceso separado, en segundo plano) ----------------
if (process.argv.includes('--primario')) {
  // Debe fijarse antes del primer fork.
  cluster.schedulingPolicy = POLITICA === 'none' ? cluster.SCHED_NONE : cluster.SCHED_RR;
  cluster.setupPrimary({ exec: MAIN, execArgv: [`--env-file=${ENV_FILE}`] });
  const pids = new Map();
  let escuchando = 0;
  const log = (m) => console.log(`[cluster ${process.pid}] ${new Date().toISOString()} ${m}`);
  const variables = Object.fromEntries(
    [
      'CATALOGO_CACHE',
      'HTTP_ADAPTER',
      'ENTORNO_CARGA',
      'LOG_REQUESTS',
      'DB_POOL_MAX',
      'REDIS_COMMAND_TIMEOUT_MS',
      'MARKETPLACE_RL_PUBLICO',
      'API_WORKERS',
    ]
      .filter((k) => config[k] !== undefined)
      .map((k) => [k, config[k]]),
  );
  const escribirInfo = () =>
    writeFileSync(
      INFO_FILE,
      JSON.stringify(
        {
          pid: process.pid,
          workers: WORKERS,
          workerPids: [...pids.values()],
          politica: POLITICA,
          poolPorWorker: POOL,
          conexionesPgMax: WORKERS * POOL,
          variables,
          iniciado: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
  const lanzar = () => {
    const w = cluster.fork();
    pids.set(w.id, w.process.pid);
    w.on('listening', () => {
      escuchando++;
      log(`worker ${w.id} (pid ${w.process.pid}) escuchando`);
      if (escuchando === WORKERS) {
        escribirInfo();
        log(
          `${WORKERS} workers listos · política ${POLITICA} · pool ${POOL} × ${WORKERS} = ${POOL * WORKERS} conexiones PG máx.`,
        );
      }
    });
  };
  cluster.on('exit', (w, code, signal) => {
    // Un worker que muere es un fallo a investigar: se registra en el log y se reemplaza para no medir con menos.
    log(
      `!!! worker ${w.id} (pid ${w.process.pid}) terminó (código ${code}, señal ${signal}); se reemplaza`,
    );
    pids.delete(w.id);
    escuchando--;
    lanzar();
    escribirInfo();
  });
  log(`arrancando ${WORKERS} workers de ${MAIN}`);
  for (let i = 0; i < WORKERS; i++) lanzar();
} else {
  // ---------------- Lanzador ----------------
  if (!Number.isInteger(WORKERS) || WORKERS < 1) {
    console.error('API_WORKERS debe ser un entero ≥ 1');
    process.exit(1);
  }
  if (WORKERS * POOL > 80) {
    console.error(
      `✗ ${WORKERS} workers × pool ${POOL} = ${WORKERS * POOL} conexiones: baja DB_POOL_MAX (máximo ~80 en total).`,
    );
    process.exit(1);
  }
  if (existsSync(PID_FILE)) {
    const pid = Number(readFileSync(PID_FILE, 'utf8'));
    let workersPrevios = [];
    try {
      const info = JSON.parse(readFileSync(INFO_FILE, 'utf8'));
      if (info.pid === pid) workersPrevios = info.workerPids;
    } catch {
      /* no era un cluster */
    }
    for (const p of [pid, ...workersPrevios]) {
      try {
        process.kill(p);
      } catch {
        /* ya no estaba */
      }
    }
    console.log(
      `API anterior detenida (pid ${pid}${workersPrevios.length ? ` y ${workersPrevios.length} workers` : ''}).`,
    );
    rmSync(PID_FILE, { force: true });
    await new Promise((r) => setTimeout(r, 1500)); // libera el puerto
  }
  rmSync(INFO_FILE, { force: true });
  writeFileSync(LOG_FILE, '');
  const log = openSync(LOG_FILE, 'a'); // 'a': los N workers escriben en el mismo archivo sin pisarse
  const hijo = spawn(process.execPath, [fileURLToPath(import.meta.url), '--primario'], {
    cwd: RAIZ,
    env: { ...process.env },
    detached: true,
    stdio: ['ignore', log, log],
  });
  hijo.unref();
  writeFileSync(PID_FILE, String(hijo.pid));

  const limite = Date.now() + 90_000;
  let listo = false;
  while (Date.now() < limite) {
    await new Promise((r) => setTimeout(r, 1000));
    if (!existsSync(INFO_FILE)) continue;
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/health/ready`);
      if (r.ok) {
        listo = true;
        break;
      }
    } catch {
      /* arrancando */
    }
  }
  if (!listo) {
    console.error(`✗ El cluster no quedó listo en 90 s. Revisa ${LOG_FILE}`);
    process.exit(1);
  }
  const info = JSON.parse(readFileSync(INFO_FILE, 'utf8'));
  console.log(
    `✓ API en cluster: ${info.workers} workers (pids ${info.workerPids.join(', ')}) en http://localhost:${PORT} · ` +
      `política ${info.politica} · pool ${info.poolPorWorker} × ${info.workers} = ${info.conexionesPgMax} conexiones PG · ` +
      `primario pid ${info.pid}`,
  );
  console.log(`  Log: ${LOG_FILE}`);
}
