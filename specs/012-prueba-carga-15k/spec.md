# Spec 012 — Prueba de carga: 15 000 usuarios con llegada escalonada (local)

**Estado:** mini-spec aprobada por el usuario el 2026-12-13 (solo archivos de prueba; sin cambios en la API).

## Objetivo

Demostrar con evidencia reproducible que la plataforma atiende **15 000 sesiones de usuario** que
llegan de forma escalonada en unos 5 minutos, en el entorno local de carga (Docker + API compilada),
y medir la **capacidad máxima sostenida** (req/s) de una instancia de la API.

## Alcance

- Solo archivos de prueba en `tests/load/`, scripts en `package.json` y esta spec.
- **Fuera de alcance:** código de la API (logger, `database.module.ts`, `env.schema.ts`), configuración
  de Windows/WSL, producción (Render, Supabase, Upstash: solo smoke ≤ 3 VUs).

## Escenario 1 — `usuarios-15k.js` (`pnpm load:usuarios-15k`)

- Executor `ramping-arrival-rate` (modelo abierto). Una iteración = una sesión de usuario.
- Sesión: categorías → tiendas → listado al azar (general, categoría, búsqueda o tienda) → detalle de
  producto → otro listado. Pausa aleatoria de 2 a 5 s entre páginas (4 pausas, ~14 s por sesión).
- Llegadas: 0→50/s en 30 s, 50/s durante 4 min 30 s, 50→0/s en 30 s.
  Cuenta: 750 + 13 500 + 750 = **15 000 sesiones** en 5 min 30 s.
- `preAllocatedVUs` 800, `maxVUs` 2 000, `discardResponseBodies: true`, `gracefulStop` 60 s.
  (Primera ejecución con 500: el pico necesitó 724 VUs y k6, al crearlos en plena prueba, descartó
  267 sesiones. Se preasignan 800 para no crear VUs durante la medición.)
- Métrica propia `sesiones_completadas` (Counter).

### Umbrales

| Métrica                                | Umbral                            |
| -------------------------------------- | --------------------------------- |
| `http_req_failed`                      | rate < 1 %                        |
| `http_req_duration{endpoint:catalogo}` | p(95) < 500 ms y p(99) < 1 500 ms |
| `checks`                               | rate > 99 %                       |
| `dropped_iterations`                   | count < 150 (1 % de 15 000)       |

## Escenario 2 — `capacidad.js` (`pnpm load:capacidad`)

- Escalones `constant-arrival-rate` de 100, 300, 600, 1 000 y 1 500 req/s, 1 min cada uno; una
  iteración = una petición GET del catálogo con la mezcla de una sesión.
- Aborta (`abortOnFail`) si un escalón supera el 5 % de errores.
- Capacidad máxima = escalón más alto con ≥ 95 % del ritmo pedido, < 1 % de errores y p95 < 500 ms.

## Evidencia (por ejecución)

`tests/load/evidencia/<AAAA-MM-DD_HH-mm-ss>_<nombre>/`: `resultado.txt` (salida completa con inicio y fin),
`resumen.json`, `reporte.html` (dashboard web de k6), `metricas.csv.gz`, `docker_stats.txt` (cada 5 s),
`sistema.txt`, `api_log_resumen.txt` (cruce con `tests/load/resultados/api.log`), `comando.txt`.
Resumen final: `tests/load/evidencia/RESUMEN_PRUEBA_15000.txt`.

## Criterio de aceptación

Las dos pruebas se ejecutan en local, la evidencia queda completa y el resumen informa los números
reales, cumplan o no los umbrales.
