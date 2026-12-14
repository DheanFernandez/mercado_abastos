# Spec 013 — Optimización de capacidad en local (cluster + ajustes de la API)

**Estado:** pedida por el usuario el 2026-12-13 ("máxima capacidad posible en local"). Rama `013-optimizacion-carga`,
publicada en origin el 2026-12-14, sin merge a `main`. El usuario revisó el 2026-12-14 los cambios de autenticación
(cookies con Fastify) y del adaptador HTTP; sus decisiones están en «Revisión del usuario (2026-12-14)».

## Objetivo

Subir la capacidad medida de la API en el entorno LOCAL de carga (Docker + API compilada) y demostrarla con evidencia
(`tests/load/evidencia/`), sin cambiar nada en producción.

## Regla de oro

Todo cambio de la API va detrás de una variable de entorno cuyo valor por defecto es el comportamiento actual. En
Render no se definen: la API de producción se comporta exactamente igual. Los valores de carga van solo en
`.env.load` (documentados en `.env.load.example`).

| Variable                | Por defecto | Carga local                                                   | Qué hace                                                                        |
| ----------------------- | ----------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `HTTP_ADAPTER`          | `express`   | `fastify`                                                     | Adaptador HTTP de NestJS (`fastify` exige `ENTORNO_CARGA=true`, FR-001)         |
| `ENTORNO_CARGA`         | `false`     | `true`                                                        | Declara el entorno de carga local; solo así se permite `HTTP_ADAPTER=fastify`   |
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

## Revisión del usuario (2026-12-14)

### FR-001 — Fastify solo en el entorno de carga

`HTTP_ADAPTER=fastify` solo se permite si el entorno se declara de carga con `ENTORNO_CARGA=true` (lo trae
`.env.load`). En cualquier otro caso la API no arranca y el error nombra `HTTP_ADAPTER` y explica por qué. Con
`HTTP_ADAPTER=express`, o sin la variable, la API arranca como siempre, con o sin `ENTORNO_CARGA`.

La regla no puede depender de `NODE_ENV`: el entorno de carga corre con `NODE_ENV=development` a propósito
(`.env.load.example`: con `production` la API exige Mercado Pago, Supabase Storage y HTTPS reales). Las pruebas de
integración corren con `NODE_ENV=test`.

Pruebas: Fastify sin la marca → no arranca; Fastify con la marca → arranca; Express o sin la variable → arranca.

### FR-002 — La misma cookie de refresh con los dos adaptadores

Express recibe `maxAge` en milisegundos y escribe `Max-Age = floor(ms / 1000)` (express 5.3.0); `@fastify/cookie`
(11.1.5, serializador `cookie` 2.0.2) lo recibe ya en segundos y exige un entero. La rama de Fastify de
`cookies.ts` convierte con `Math.floor(ms / 1000)` y añade el mismo `Expires` que Express. Una prueba de integración
lee `Set-Cookie` con cada adaptador y exige el mismo valor, `Max-Age`, `Expires`, `Path`, `HttpOnly`, `Secure` y
`SameSite`.

Verificado el 2026-12-14 (`test/adaptador-http.e2e-spec.ts`): las dos cookies coinciden y `cookies.ts` no cambia. Si
se quita la conversión, la prueba falla (`Max-Age=2592000999` frente a `2592000`). Única diferencia, sin efecto: al
borrar, `@fastify/cookie` añade `Max-Age=0` y Express no pone `Max-Age`; las dos llevan `Expires` de 1970 y el
navegador borra la cookie en el acto.

### DC-01 — Diferencia conocida: lector de JSON con Fastify

El lector de JSON de Fastify (`configurarFastify` en `app.setup.ts`) acepta un cuerpo que sea un valor suelto
(`"abc"`, `123`, `true`, `null`). El de Express (`body-parser` en modo estricto) solo acepta objetos o listas y
responde 400 `VALIDACION` a todo lo demás. No se cambia el código: Fastify solo corre en la carga local (FR-001).

**Condición antes de usar Fastify fuera del entorno de carga local:** igualar el lector estricto de Express (solo
objetos o listas; si no, 400 `VALIDACION`), con una prueba que lo compruebe con los dos adaptadores.

## Criterios

- Pruebas unitarias, de integración (con Express y con `HTTP_ADAPTER=fastify ENTORNO_CARGA=true`) y E2E principales
  en verde.
- FR-001 y FR-002 con sus pruebas (unitarias del esquema e integración con los dos adaptadores).
- Cada medición deja su carpeta de evidencia completa. Solo números reales en `RESUMEN_PRUEBA_15000.txt`.
