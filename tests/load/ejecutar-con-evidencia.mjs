#!/usr/bin/env node
// Ejecuta un script k6 de tests/load y guarda la EVIDENCIA completa en
// tests/load/evidencia/<AAAA-MM-DD_HH-mm-ss>_<nombre>/ (spec 012):
//   resultado.txt       salida completa de k6 (tee), con hora de inicio y fin
//   resumen.json        handleSummary de k6 (lo escribe el propio script vía EVIDENCIA_DIR)
//   reporte.html        dashboard web de k6 exportado (K6_WEB_DASHBOARD_EXPORT)
//   metricas.csv.gz     métricas crudas (--out csv), comprimidas
//   docker_stats.txt    `docker stats --no-stream` cada 5 s, con hora, + CPU/RAM del equipo
//   sistema.txt         CPU, RAM, Windows, k6, Node, Docker, PostgreSQL, Redis, commit de git
//   api_log_resumen.txt peticiones del log de la API en el rango de la prueba, por código de estado
//   comando.txt         comandos exactos
// Uso: node tests/load/ejecutar-con-evidencia.mjs <capacidad|usuarios-15k>   (la API ya debe estar arriba)
import { execFileSync, spawn, execFile } from 'node:child_process';
import {
  appendFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import { dirname, join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMPOSE = join(RAIZ, 'docker-compose.load.yml');
const API_LOG = join(RAIZ, 'tests', 'load', 'resultados', 'api.log');
const [, , nombre, ...resto] = process.argv;
if (!nombre || !existsSync(join(RAIZ, 'tests', 'load', `${nombre}.js`))) {
  console.error(
    'Uso: node tests/load/ejecutar-con-evidencia.mjs <capacidad|usuarios-15k|...> [--etiqueta=x] [-e CLAVE=valor ...]',
  );
  process.exit(1);
}
// --etiqueta=x se añade al nombre de la carpeta; los -e CLAVE=valor pasan tal cual a k6.
const etiqueta = resto.findLast((a) => a.startsWith('--etiqueta='))?.split('=')[1] ?? '';
const extraK6 = [];
for (let i = 0; i < resto.length; i++) {
  if (resto[i] === '-e' && resto[i + 1]) extraK6.push('-e', resto[++i]);
}
// Parada de seguridad: CPU del equipo ≥ CPU_LIMITE % en CPU_MUESTRAS muestras seguidas (cada 5 s) → se
// detiene k6 por su API REST (localhost:6565), que termina ordenadamente y escribe el resumen.
const CPU_LIMITE = Number(process.env.CPU_LIMITE ?? 95);
const CPU_MUESTRAS = Number(process.env.CPU_MUESTRAS ?? 6);

const dos = (n) => String(n).padStart(2, '0');
const fechaHora = (d = new Date()) =>
  `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
const hora = (d = new Date()) => fechaHora(d).slice(11);

const inicioCarpeta = new Date();
const carpetaNombre = `${fechaHora(inicioCarpeta).replace(' ', '_').replace(/:/g, '-')}_${nombre}${etiqueta ? `-${etiqueta}` : ''}`;
const DIR = join(RAIZ, 'tests', 'load', 'evidencia', carpetaNombre);
const DIR_REL = relative(RAIZ, DIR).replace(/\\/g, '/');
mkdirSync(DIR, { recursive: true });
const archivo = (n) => join(DIR, n);

// ---------- .env.load (igual que scripts/load-k6.mjs) ----------
const env = {};
const envFile = join(RAIZ, '.env.load');
if (existsSync(envFile)) {
  for (const linea of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(linea.trim());
    if (m) env[m[1]] = m[2];
  }
}
const BASE_URL = `http://localhost:${env.PORT ?? '4100'}`;

// ---------- sistema.txt ----------
function salida(cmd, args) {
  try {
    return execFileSync(cmd, args, {
      cwd: RAIZ,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (e) {
    return `(no disponible: ${String(e.message).split('\n')[0]})`;
  }
}
const ps = (comando) => salida('powershell', ['-NoProfile', '-Command', comando]);
/** Cómo corre la API: scripts/load-cluster.mjs deja api.info.json; si su pid no es el de api.pid, es un solo proceso. */
function modoApi() {
  const dirRes = join(RAIZ, 'tests', 'load', 'resultados');
  try {
    const pid = readFileSync(join(dirRes, 'api.pid'), 'utf8').trim();
    const info = JSON.parse(readFileSync(join(dirRes, 'api.info.json'), 'utf8'));
    if (String(info.pid) === pid) {
      return `CLUSTER node:cluster · ${info.workers} workers (pids ${info.workerPids.join(', ')}) · política ${info.politica} · variables: ${JSON.stringify(info.variables)}`;
    }
  } catch {
    /* sin cluster */
  }
  // La API de un proceso hereda el entorno de quien la lanza, y --env-file no sobrescribe lo que ya está en él:
  // una variable del entorno gana a .env.load (se marca con «(entorno)»).
  const flags = [
    'CATALOGO_CACHE',
    'HTTP_ADAPTER',
    'ENTORNO_CARGA',
    'LOG_REQUESTS',
    'LOG_ASYNC',
    'DB_POOL_MAX',
    'MARKETPLACE_RL_PUBLICO',
  ]
    .filter((k) => process.env[k] !== undefined || env[k] !== undefined)
    .map((k) =>
      process.env[k] !== undefined ? `${k}=${process.env[k]} (entorno)` : `${k}=${env[k]}`,
    )
    .join(' ');
  return `UN proceso Node (node apps/api/dist/main.js), sin cluster · variables: ${flags}`;
}
// Rendimiento de la CPU ANTES de empezar (3 muestras de 1 s): % de la frecuencia nominal, total y núcleo más rápido.
const rendimientoAntes = ps(
  "$s=(Get-Counter '\\Información del procesador(*)\\% de rendimiento del procesador' -SampleInterval 1 -MaxSamples 3).CounterSamples; " +
    "$t=$s | Where-Object { $_.InstanceName -eq '_total' }; $c=$s | Where-Object { $_.InstanceName -notlike '*_total*' }; " +
    "'total ' + [int]($t | Measure-Object CookedValue -Average).Average + ' % - nucleo mas rapido ' + [int]($c | Measure-Object CookedValue -Maximum).Maximum + ' % (100 % = 1700 MHz nominales)'",
);
const sistema = [
  `Evidencia: ${DIR_REL}`,
  `Generado: ${fechaHora()}`,
  '',
  '== Equipo ==',
  `CPU: ${os.cpus()[0]?.model.trim()} · ${os.cpus().length} hilos lógicos`,
  ps(
    '$p=Get-CimInstance Win32_Processor; "Núcleos físicos: " + $p.NumberOfCores + " · Hilos: " + $p.NumberOfLogicalProcessors + " · MHz máx: " + $p.MaxClockSpeed',
  ),
  `RAM total: ${(os.totalmem() / 1024 ** 3).toFixed(1)} GB · RAM libre al empezar: ${(os.freemem() / 1024 ** 3).toFixed(1)} GB`,
  ps(
    '$o=Get-CimInstance Win32_OperatingSystem; "Windows: " + $o.Caption + " " + $o.Version + " (build " + $o.BuildNumber + ")"',
  ),
  '',
  `Rendimiento de la CPU antes de empezar: ${rendimientoAntes}`,
  '',
  '== Versiones ==',
  `k6: ${salida('k6', ['version'])}`,
  `Node (API y orquestador): ${process.version}`,
  `Docker: cliente ${salida('docker', ['version', '--format', '{{.Client.Version}}'])} · servidor ${salida('docker', ['version', '--format', '{{.Server.Version}}'])}`,
  `Docker (VM WSL2): ${salida('docker', ['info', '--format', 'CPUs={{.NCPU}} Mem={{.MemTotal}} Kernel={{.KernelVersion}} SO={{.OperatingSystem}}'])}`,
  `PostgreSQL: ${salida('docker', ['compose', '-f', COMPOSE, 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-tAc', 'select version()'])}`,
  `PostgreSQL max_connections: ${salida('docker', ['compose', '-f', COMPOSE, 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-tAc', 'show max_connections'])}`,
  `Redis: ${salida('docker', ['compose', '-f', COMPOSE, 'exec', '-T', 'redis', 'redis-server', '--version'])}`,
  '',
  '== Contenedores ==',
  salida('docker', [
    'compose',
    '-f',
    COMPOSE,
    'ps',
    '--format',
    'table {{.Name}}\t{{.Image}}\t{{.Ports}}\t{{.Status}}',
  ]),
  '',
  '== API ==',
  `BASE_URL: ${BASE_URL} · ${modoApi()}`,
  `Health: ${salida('curl', ['-s', `${BASE_URL}/health/ready`])}`,
  '',
  '== Git ==',
  `Commit (git rev-parse HEAD): ${salida('git', ['rev-parse', 'HEAD'])}`,
  `Rama: ${salida('git', ['branch', '--show-current'])}`,
  'Archivos sin commit (git status --short):',
  salida('git', ['status', '--short']),
];
writeFileSync(archivo('sistema.txt'), sistema.join('\n') + '\n');

// ---------- docker_stats.txt: muestra cada 5 s + CPU/RAM del equipo ----------
const STATS = archivo('docker_stats.txt');
writeFileSync(STATS, `docker stats --no-stream cada 5 s · ${nombre} · inicio ${fechaHora()}\n`);
let muestreando = true;
let cpuPrevia = os.cpus().map((c) => c.times);
let cpuMax = 0;
let cpuAltaSeguida = 0;
let paradaPorCpu = '';
let procesoK6 = null;
let ramLibreMin = os.freemem();
const cpusEquipo = () => {
  const ahora = os.cpus().map((c) => c.times);
  let ocupado = 0;
  let total = 0;
  ahora.forEach((t, i) => {
    const p = cpuPrevia[i];
    const d = (k) => t[k] - p[k];
    const tot = d('user') + d('nice') + d('sys') + d('idle') + d('irq');
    total += tot;
    ocupado += tot - d('idle');
  });
  cpuPrevia = ahora;
  return total > 0 ? (ocupado / total) * 100 : 0;
};
const muestraDocker = () =>
  new Promise((resolve) =>
    execFile(
      'docker',
      [
        'stats',
        '--no-stream',
        '--format',
        'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.NetIO}}\t{{.BlockIO}}\t{{.PIDs}}',
      ],
      { encoding: 'utf8' },
      (err, out) => resolve(err ? `(error: ${err.message.split('\n')[0]})` : out.trim()),
    ),
  );
const bucleStats = (async () => {
  while (muestreando) {
    const t0 = Date.now();
    const docker = await muestraDocker();
    const cpu = cpusEquipo();
    const libre = os.freemem();
    cpuMax = Math.max(cpuMax, cpu);
    ramLibreMin = Math.min(ramLibreMin, libre);
    appendFileSync(
      STATS,
      `\n=== ${fechaHora()} · CPU equipo ${cpu.toFixed(0)} % · RAM libre ${(libre / 1024 ** 3).toFixed(1)} GB ===\n${docker}\n`,
    );
    cpuAltaSeguida = cpu >= CPU_LIMITE ? cpuAltaSeguida + 1 : 0;
    if (cpuAltaSeguida >= CPU_MUESTRAS && !paradaPorCpu) {
      paradaPorCpu = `CPU ≥ ${CPU_LIMITE} % en ${CPU_MUESTRAS} muestras seguidas (${fechaHora()})`;
      appendFileSync(STATS, `\n!!! PARADA DE SEGURIDAD: ${paradaPorCpu}. Se detiene k6.\n`);
      console.log(`\n!!! PARADA DE SEGURIDAD: ${paradaPorCpu}. Se detiene k6.`);
      fetch('http://localhost:6565/v1/status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: { type: 'status', id: 'default', attributes: { stopped: true } },
        }),
      })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
        })
        .catch((e) => {
          appendFileSync(
            STATS,
            `(no se pudo detener k6 por REST: ${e.message}; se termina el proceso)\n`,
          );
          procesoK6?.kill();
        });
    }
    const espera = 5000 - (Date.now() - t0);
    if (espera > 0 && muestreando) await new Promise((r) => setTimeout(r, espera));
  }
})();

// ---------- k6 con tee a resultado.txt ----------
const csvRel = `${DIR_REL}/metricas.csv`;
const k6Args = [
  'run',
  '-e',
  `BASE_URL=${BASE_URL}`,
  '-e',
  `EVIDENCIA_DIR=${DIR_REL}`,
  '--address',
  'localhost:6565', // API REST de k6 (en v2 viene desactivada): la usa la parada de seguridad
  ...extraK6,
  '--out',
  `csv=${csvRel}`,
  `tests/load/${nombre}.js`,
];
const k6Env = {
  K6_WEB_DASHBOARD: 'true',
  K6_WEB_DASHBOARD_EXPORT: `${DIR_REL}/reporte.html`,
  K6_WEB_DASHBOARD_OPEN: 'false',
};
const lineaK6 =
  Object.entries(k6Env)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ') +
  ' k6 ' +
  k6Args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
writeFileSync(
  archivo('comando.txt'),
  [
    `Comando pnpm: ${process.env.npm_lifecycle_event ? `pnpm ${process.env.npm_lifecycle_event}` : '(ejecutado sin pnpm)'}`,
    `Script de package.json: ${process.env.npm_lifecycle_script ?? '-'}`,
    `Orquestador: node tests/load/ejecutar-con-evidencia.mjs ${nombre}`,
    `Directorio de trabajo: ${RAIZ}`,
    '',
    'Comando k6 exacto (variables de entorno + línea):',
    lineaK6,
    '',
    'PowerShell equivalente:',
    Object.entries(k6Env)
      .map(([k, v]) => `$env:${k}='${v}';`)
      .join(' ') +
      ' k6 ' +
      k6Args.join(' '),
    '',
    'Muestreo: docker stats --no-stream cada 5 s (docker_stats.txt)',
    'Compresión: metricas.csv -> metricas.csv.gz (zlib gzip, Node)',
  ].join('\n') + '\n',
);

// Frecuencia real de la CPU (detecta limitación térmica o de energía): typeperf cada 5 s → cpu_rendimiento.csv.
// "% de rendimiento del procesador" > 100 = turbo; < 100 = por debajo de la frecuencia nominal (nombres de Windows en español).
const CONTADORES = [
  '\\Información del procesador(_Total)\\% de rendimiento del procesador',
  '\\Información del procesador(_Total)\\Frecuencia del procesador',
  '\\Procesador(_Total)\\% de tiempo de procesador',
];
const typeperf = spawn(
  'typeperf',
  [...CONTADORES, '-si', '5', '-o', archivo('cpu_rendimiento.csv'), '-y'],
  {
    stdio: 'ignore',
  },
);
typeperf.on('error', () => {});
function resumenRendimiento() {
  try {
    const filas = readFileSync(archivo('cpu_rendimiento.csv'), 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(1);
    const valores = filas
      .map((l) => l.split('","').map((c) => Number(c.replace(/"/g, '').replace(',', '.'))))
      .filter((c) => c.length >= 4 && !Number.isNaN(c[1]));
    if (valores.length === 0) return '(sin datos de typeperf)';
    const rend = valores.map((c) => c[1]);
    const mhz = valores.map((c) => c[2]);
    const prom = (a) => a.reduce((s, x) => s + x, 0) / a.length;
    return `% rendimiento CPU: medio ${prom(rend).toFixed(0)} %, mínimo ${Math.min(...rend).toFixed(0)} %, máximo ${Math.max(...rend).toFixed(0)} % · frecuencia media ${prom(mhz).toFixed(0)} MHz (nominal 1700)`;
  } catch {
    return '(sin datos de typeperf)';
  }
}

const RESULTADO = archivo('resultado.txt');
const tee = createWriteStream(RESULTADO);
const inicio = new Date();
tee.write(
  `=== ${nombre} · INICIO ${fechaHora(inicio)} · CPU antes de empezar: ${rendimientoAntes} ===\n$ ${lineaK6}\n\n`,
);
console.log(`Evidencia en ${DIR_REL}\nInicio ${fechaHora(inicio)}`);

const codigo = await new Promise((resolve) => {
  const hijo = spawn('k6', k6Args, { cwd: RAIZ, env: { ...process.env, ...k6Env } });
  procesoK6 = hijo;
  for (const flujo of [hijo.stdout, hijo.stderr]) {
    flujo.on('data', (b) => {
      process.stdout.write(b);
      tee.write(b);
    });
  }
  hijo.on('error', (e) => {
    tee.write(`\n(no se pudo ejecutar k6: ${e.message})\n`);
    resolve(-1);
  });
  hijo.on('close', (c) => resolve(c ?? -1));
});
const fin = new Date();
muestreando = false;
await bucleStats;
typeperf.kill();
await new Promise((r) => setTimeout(r, 500));
const rendimiento = resumenRendimiento();
const duracionS = Math.round((fin - inicio) / 1000);
tee.write(
  `\n=== ${nombre} · FIN ${fechaHora(fin)} · duración ${duracionS} s · código de salida de k6: ${codigo}` +
    `${codigo === 0 ? ' (todos los umbrales cumplidos)' : codigo === 99 ? ' (algún umbral NO se cumplió)' : ''} ===\n` +
    (paradaPorCpu ? `=== PARADA DE SEGURIDAD: ${paradaPorCpu} ===\n` : '') +
    `=== CPU máxima del equipo en una muestra: ${cpuMax.toFixed(0)} % · ${rendimiento} ===\n`,
);
await new Promise((r) => tee.end(r));
appendFileSync(
  STATS,
  `\nFin ${fechaHora()} · CPU máxima del equipo en una muestra: ${cpuMax.toFixed(0)} % · RAM libre mínima: ${(ramLibreMin / 1024 ** 3).toFixed(1)} GB\n`,
);

// ---------- metricas.csv.gz ----------
const csv = join(RAIZ, csvRel);
if (existsSync(csv)) {
  const bytes = statSync(csv).size;
  await pipeline(createReadStream(csv), createGzip({ level: 6 }), createWriteStream(`${csv}.gz`));
  rmSync(csv);
  console.log(`metricas.csv (${(bytes / 1024 ** 2).toFixed(1)} MB) comprimido en metricas.csv.gz`);
}

// ---------- api_log_resumen.txt ----------
// Formato de Nest: "[Nest] 23332  - 06/12/2026, 2:57:30     LOG [HTTP] GET /ruta 200 45ms ip=... req=..."
function resumenLog() {
  if (!existsSync(API_LOG)) return `No existe ${API_LOG}`;
  const desde = Math.floor(inicio.getTime() / 1000) * 1000;
  const hasta = Math.ceil(fin.getTime() / 1000) * 1000;
  const RE =
    /\[Nest\] (\d+)\s+-\s+(\d{2})\/(\d{2})\/(\d{4}),\s+(\d{1,2}):(\d{2}):(\d{2})\s+\w+\s+\[HTTP\] (\w+) (\S+) (\d{3}) (\d+)ms/;
  const porEstado = {};
  const porRuta = {};
  const porPid = {};
  let total = 0;
  let fuera = 0;
  let avisos = 0;
  for (const linea of readFileSync(API_LOG, 'utf8').split(/\r?\n/)) {
    if (/\bWARN\b|\bERROR\b/.test(linea) && !linea.includes('[HTTP]')) avisos++;
    const m = RE.exec(linea);
    if (!m) continue;
    const t = new Date(+m[4], +m[3] - 1, +m[2], +m[5], +m[6], +m[7]).getTime();
    if (t < desde || t > hasta) {
      fuera++;
      continue;
    }
    total++;
    porEstado[m[10]] = (porEstado[m[10]] ?? 0) + 1;
    porPid[m[1]] = (porPid[m[1]] ?? 0) + 1;
    const ruta = m[9].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id');
    porRuta[ruta] = (porRuta[ruta] ?? 0) + 1;
  }
  const cuenta = (f) =>
    Object.entries(porEstado)
      .filter(([c]) => f(+c))
      .reduce((s, [, n]) => s + n, 0);
  let k6Reqs = '?';
  try {
    const r = JSON.parse(readFileSync(archivo('resumen.json'), 'utf8'));
    k6Reqs = r.metrics.http_reqs.values.count;
  } catch {
    /* sin resumen */
  }
  return [
    `Fuente: tests/load/resultados/api.log (líneas [HTTP] del middleware de registro; /health no se registra)`,
    `Rango de la prueba: ${fechaHora(inicio)} → ${fechaHora(fin)}`,
    '',
    `Peticiones registradas por la API en el rango: ${total}`,
    `  200: ${porEstado['200'] ?? 0}`,
    `  otras 2xx/3xx: ${cuenta((c) => c >= 201 && c < 400)}`,
    `  4xx: ${cuenta((c) => c >= 400 && c < 500)}  (de ellas 429: ${porEstado['429'] ?? 0})`,
    `  5xx: ${cuenta((c) => c >= 500)}`,
    `Detalle por código: ${JSON.stringify(porEstado)}`,
    `Líneas [HTTP] fuera del rango (arranque u otras pruebas): ${fuera}`,
    `Líneas WARN/ERROR no HTTP en todo el log: ${avisos}`,
    '',
    `Peticiones según k6 (http_reqs, incluye /health del calentamiento, que la API no registra): ${k6Reqs}`,
    `Diferencia k6 − API: ${typeof k6Reqs === 'number' ? k6Reqs - total : '?'}`,
    '',
    'Por proceso (pid de Nest; con cluster, un pid por worker):',
    ...Object.entries(porPid)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([p, n]) =>
          `  pid ${p.padEnd(7)} ${String(n).padStart(8)}  (${total ? ((n / total) * 100).toFixed(1) : 0} %)`,
      ),
    total === 0 ? '  (sin líneas [HTTP]: LOG_REQUESTS=false desactiva el log por petición)' : '',
    'Por ruta (ids normalizados):',
    ...Object.entries(porRuta)
      .sort((a, b) => b[1] - a[1])
      .map(([r, n]) => `  ${String(n).padStart(8)}  ${r}`),
  ].join('\n');
}
writeFileSync(archivo('api_log_resumen.txt'), resumenLog() + '\n');

const faltan = [
  'resultado.txt',
  'resumen.json',
  'reporte.html',
  'metricas.csv.gz',
  'docker_stats.txt',
  'sistema.txt',
  'api_log_resumen.txt',
  'comando.txt',
].filter((f) => !existsSync(archivo(f)));
console.log(`\nFin ${fechaHora(fin)} (${duracionS} s) · k6 salió con ${codigo}`);
console.log(
  faltan.length
    ? `FALTAN en la evidencia: ${faltan.join(', ')}`
    : `Evidencia completa en ${DIR_REL}`,
);
process.exit(codigo === 0 ? 0 : codigo);
