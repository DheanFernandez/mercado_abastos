# Spec 013 — Optimización de capacidad en local (cluster + ajustes de la API)

**Estado:** pedida por el usuario el 2026-12-13 ("máxima capacidad posible en local"). Rama `013-optimizacion-carga`,
sin merge ni push. Los cambios de autenticación (cookies con Fastify) y del adaptador HTTP deben revisarse con el
usuario antes de darlos por buenos (CLAUDE.md).

## Objetivo

Subir la capacidad medida de la API en el entorno LOCAL de carga (Docker + API compilada) y demostrarla con evidencia
(`tests/load/evidencia/`), sin cambiar nada en producción.

## Regla de oro

Todo cambio de la API va detrás de una variable de entorno cuyo valor por defecto es el comportamiento actual. En
Render no se definen: la API de producción se comporta exactamente igual. Los valores de carga van solo en
`.env.load` (documentados en `.env.load.example`).

| Variable                | Por defecto | Carga local                                                   | Qué hace                                                                        |
| ----------------------- | ----------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `HTTP_ADAPTER`          | `express`   | `fastify`                                                     | Adaptador HTTP de NestJS                                                        |
| `LOG_REQUESTS`          | `true`      | `false` (`true` en las pruebas de 15 000, para cruzar con k6) | Línea `[HTTP]` por petición y `HIT/MISS` de la caché                            |
| `LOG_ASYNC`             | `false`     | (opcional)                                                    | stdout asíncrono con `pino.destination` (SonicBoom)                             |
| `DB_POOL_MAX`           | `10`        | `10`                                                          | Pool de PostgreSQL por proceso (workers × pool ≤ ~80)                           |
| `REDIS_AUTO_PIPELINING` | `false`     | `true`                                                        | ioredis `enableAutoPipelining` en el cliente de aceleración                     |
| `RL_EVALSHA`            | `false`     | `true`                                                        | Límite por IP con EVALSHA (`defineCommand`) en vez de EVAL con el script entero |
| `CATALOGO_HIT_CRUDO`    | `false`     | `true`                                                        | Acierto de caché enviado tal cual, sin `JSON.parse` + `JSON.stringify`          |

Fuera de la API: `scripts/load-cluster.mjs` (`API_WORKERS`, `API_CLUSTER_POLICY`), solo para la carga local.

## Decisiones con evidencia

- **Perfil de CPU** (1 proceso a 1 000 req/s): escrituras a Redis (~6 %, el EVAL envía el Lua completo en cada GET),
  log síncrono por petición (~6 %), Express (~6 %: router, re-serialización, ETag sha1), PostgreSQL (~2 %).
- **Cluster:** `node:cluster` con política `rr` (reparto parejo: 26,5/25,1/24,7/23,7 %); con `none` (defecto de Node en
  Windows) el reparto era 31,7/27,0/22,2/19,1 %. No hizo falta nginx. 6 y 8 workers no se probaron: con 4 la CPU
  ya llegó al 100 %.
- **Cascada de Redis (`commandTimeout` 500 ms):** no se observó (0 timeouts en 455 000 líneas de log de una corrida
  saturada con p95 de 5–7 s). No se cambia: es la protección de producción ante un Redis caído.

- **Fastify:** la primera corrida de integración con `HTTP_ADAPTER=fastify` dio 6 fallos de 889. Dos causas, ambas
  corregidas en `app.setup.ts`: `configurarApp` decidía por la variable y no por el adaptador real de la app
  (`app.e2e-spec.ts` crea su propia app Express), y `maxParamLength: 500` cortaba con 414 una ruta de 5 000
  caracteres antes del guard (ahora 16 384, como Express, que no tiene tope). Tras la corrección: 71/889 en verde.
- **Resultado con 1 proceso** (mismo estado térmico): sin ajustes, 836 req/s con p95 de 5,9 s (23:56); con Fastify y
  todos los ajustes, 1 750 req/s sostenidas con p95 de 196 ms (00:04). Frente a la línea base con el equipo fresco
  (1 000 req/s, 22:47): +75 %.

## Criterios

- Pruebas unitarias, de integración (con Express y con `HTTP_ADAPTER=fastify`) y E2E principales en verde.
- Cada medición deja su carpeta de evidencia completa. Solo números reales en `RESUMEN_PRUEBA_15000.txt`.
