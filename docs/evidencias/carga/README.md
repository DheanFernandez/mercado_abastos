# Evidencia de pruebas de carga (criterios 11 y 13)

Corridas locales del 2026-12-01 con `tests/load` sobre la API compilada (`node dist/main.js`), PostgreSQL 17 y Redis 7 en
Docker, con la semilla de carga (20 puestos, ~300 productos). Máquina de desarrollo (Windows 11); las cifras valen para
**comparar** con y sin caché, no como capacidad de producción (Render free es mucho más pequeño).

| Archivo                                        | Qué es                                                         |
| ---------------------------------------------- | -------------------------------------------------------------- |
| [`comparacion-cache.md`](comparacion-cache.md) | Tabla lado a lado de `carga-catalogo.js` con y sin caché Redis |
| `carga-catalogo-cache-on-*.txt`                | Resumen k6, 0→50→100 VUs en 4 min, `CATALOGO_CACHE=on`         |
| `carga-catalogo-cache-off-*.txt`               | Lo mismo con `CATALOGO_CACHE=off` (`X-Cache: BYPASS`)          |
| `flujo-cliente-*.txt`                          | 20 VUs: login + catálogo + `lookup` del carrito                |
| `smoke-*.txt`                                  | Smoke local, 1 VU, 30 s                                        |

Hay **dos tandas** de corridas del mismo día (los `.txt` llevan la hora UTC en el nombre):

| Tanda | Archivos                                                                                                    | Resultado del catálogo con 100 VUs                                                                                                                                                                             |
| ----- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1ª    | `*22-03-14*` (con) y `*22-07-26*` (sin), [`comparacion-cache.md`](comparacion-cache.md)                     | Con caché p(95) 60,7 ms y mediana 11,1 ms; sin caché p(95) 141,0 ms y mediana 58,5 ms. 0 % de errores. Umbrales cumplidos                                                                                      |
| 2ª    | `*22-46-44*` (con) y `*22-53-32*` (sin), [`comparacion-cache-2-corrida.md`](comparacion-cache-2-corrida.md) | Con caché p(95) **542,4 ms** (umbral de 500 ms **no cumplido**, k6 salió con código 99), mediana 22,0 ms, 165 req/s, 74 % `HIT`; sin caché p(95) 110,0 ms, mediana 31,7 ms, 203 req/s. 0 % de errores en ambas |

Las dos tandas usan la misma configuración y difieren mucho en las colas de latencia; no se investigó la causa (equipo de
desarrollo local). Lo que se repite: 0 % de errores y la mayoría de las lecturas del catálogo servidas desde Redis. Los
`flujo-cliente-*` (20 VUs, p(95) 33,7 ms en la 2ª tanda) y `smoke-*` locales cumplen sus umbrales. Cómo reproducirlo:
[`tests/load/README.md`](../../../tests/load/README.md) y [`docs/cache.md`](../../cache.md).

`smoke-2026-12-01T22-56-30.txt` es el smoke contra **producción** (`pnpm load:smoke:prod`, 1 VU): 0 % de errores; el p(95)
global de 11,45 s y el máximo de 20 s se atribuyen al arranque en frío de Render gratuito; el catálogo dio p(95) 249,7 ms. Los demás
scripts no se ejecutan contra producción (el _guard_ los aborta).

## Capturas de pantalla (`capturas/`)

Capturas de terminal y de GitHub Actions tomadas el 2026-12-01 como evidencia de las pruebas ejecutadas.

| Captura                                                                         | Qué muestra                                                                                    |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [`01-entorno-local-load-env-up.png`](capturas/01-entorno-local-load-env-up.png) | `pnpm load:env:up`: Docker (PostgreSQL 54330, Redis 63800), semilla y API compilada en 4100    |
| [`02-smoke-local.png`](capturas/02-smoke-local.png)                             | `pnpm load:smoke`: 1 VU, 30 s, 120 checks al 100 %, p(95) 10,5 ms                              |
| [`03-flujo-cliente-20vu.png`](capturas/03-flujo-cliente-20vu.png)               | `pnpm load:flujo`: 20 VUs, 2 min, 9 795 checks al 100 %, 0 % de fallos, p(95) 33,7 ms          |
| [`04-catalogo-con-cache.png`](capturas/04-catalogo-con-cache.png)               | `pnpm load:catalogo:con-cache`: 100 VUs, 0 % de fallos, 29 562 HIT; umbral de latencia cruzado |
| [`05-catalogo-sin-cache.png`](capturas/05-catalogo-sin-cache.png)               | `pnpm load:catalogo:sin-cache`: 100 VUs, 0 % de fallos, p(95) 110 ms                           |
| [`06-comparacion-con-sin-cache.png`](capturas/06-comparacion-con-sin-cache.png) | `pnpm load:comparar`: tabla lado a lado con y sin caché Redis                                  |
| [`07-ci-pipeline-deploy-smoke.png`](capturas/07-ci-pipeline-deploy-smoke.png)   | CI en `main` (merge del PR #24): lint/build/test, integración, despliegue en Render y smoke    |
| [`08-ci-lint-build-test.png`](capturas/08-ci-lint-build-test.png)               | Resumen Vitest del job «Lint, build y test»: 58 + 460 pruebas                                  |
| [`09-ci-integracion-vitest.png`](capturas/09-ci-integracion-vitest.png)         | Resumen Vitest del job «Integración (PostgreSQL + Redis)»: 863 pruebas en 65 archivos          |
| [`10-smoke-produccion.png`](capturas/10-smoke-produccion.png)                   | `pnpm load:smoke:prod`: smoke de solo lectura contra producción, 100 % de checks               |

Nota: en la captura 04 el umbral `p(95) < 500 ms` del catálogo se cruzó (p(95) 542 ms, k6 salió con código 99) en esa
corrida con caché, mientras que el resumen de texto de arriba registra p(95) 60,7 ms en otra corrida. Ambas son
evidencia real; conviene explicar la diferencia si el profesor la pregunta.
