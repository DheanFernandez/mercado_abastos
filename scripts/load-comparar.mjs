#!/usr/bin/env node
// Compara la última corrida de carga-catalogo con caché (LABEL=cache-on) y sin ella (LABEL=cache-off) y escribe
// tests/load/resultados/comparacion-cache.md (evidencia del criterio 11). Uso: node scripts/load-comparar.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'load', 'resultados');
const ultimo = (etiqueta) => {
  const f = readdirSync(DIR)
    .filter((n) => n.startsWith(`carga-catalogo-${etiqueta}-`) && n.endsWith('.json'))
    .sort()
    .at(-1);
  if (!f)
    throw new Error(
      `No hay resultados de carga-catalogo con LABEL=${etiqueta}. Ejecuta pnpm load:catalogo:${etiqueta === 'cache-on' ? 'con' : 'sin'}-cache`,
    );
  return { archivo: f, data: JSON.parse(readFileSync(join(DIR, f), 'utf8')) };
};
const v = (data, metrica) => data.metrics[metrica]?.values ?? data.metrics[metrica] ?? {};
const ms = (n) => (n === undefined ? '—' : `${n.toFixed(1)} ms`);
const on = ultimo('cache-on');
const off = ultimo('cache-off');
const filas = [
  ['Peticiones totales', (d) => v(d, 'http_reqs').count],
  ['Rendimiento (req/s)', (d) => v(d, 'http_reqs').rate?.toFixed(1)],
  ['Errores (http_req_failed)', (d) => `${(v(d, 'http_req_failed').rate * 100).toFixed(2)} %`],
  ['Latencia media', (d) => ms(v(d, 'http_req_duration').avg)],
  ['Latencia mediana', (d) => ms(v(d, 'http_req_duration').med)],
  ['Latencia p(90)', (d) => ms(v(d, 'http_req_duration')['p(90)'])],
  ['Latencia p(95)', (d) => ms(v(d, 'http_req_duration')['p(95)'])],
  ['Latencia máxima', (d) => ms(v(d, 'http_req_duration').max)],
  ['X-Cache: HIT', (d) => v(d, 'x_cache_hit').count ?? 0],
  ['X-Cache: MISS', (d) => v(d, 'x_cache_miss').count ?? 0],
  ['X-Cache: BYPASS', (d) => v(d, 'x_cache_bypass').count ?? 0],
];
const md = [
  '# Comparación con y sin caché Redis (carga-catalogo.js)',
  '',
  `Con caché: \`${on.archivo}\` · Sin caché (CATALOGO_CACHE=off): \`${off.archivo}\``,
  '',
  '| Métrica | Con caché | Sin caché |',
  '| --- | ---: | ---: |',
  ...filas.map(([n, f]) => `| ${n} | ${f(on.data)} | ${f(off.data)} |`),
  '',
].join('\n');
writeFileSync(join(DIR, 'comparacion-cache.md'), md);
console.log(md);
