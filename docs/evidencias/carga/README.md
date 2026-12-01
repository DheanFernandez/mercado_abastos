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

Resultado: ambos umbrales (`http_req_failed < 1 %`, `p(95) < 500 ms` en el catálogo) se cumplen en las tres pruebas.
Con caché, el p(95) del catálogo bajó de 141 ms a 60,7 ms y la mediana de 58,5 ms a 11,1 ms; el rendimiento subió de 190 a
220 req/s (el techo lo fija el _think time_ de 1 s por VU, no el servidor). Del tráfico del catálogo, 39 520 respuestas
fueron `HIT` y 161 `MISS`. Cómo reproducirlo: [`tests/load/README.md`](../../../tests/load/README.md) y [`docs/cache.md`](../../cache.md).

No se ejecutó ninguna prueba de carga contra producción (solo el _guard_ de que `carga-catalogo.js` aborta con `BASE_URL`
remoto). El smoke de producción lo ejecuta el usuario con `pnpm load:smoke:prod`.
