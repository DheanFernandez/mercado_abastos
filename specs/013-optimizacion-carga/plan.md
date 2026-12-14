# Plan — Spec 013 (optimización de capacidad en local)

Este plan se creó el 2026-12-14, tras la revisión del usuario. Hasta entonces la spec 013 solo tenía `spec.md` y
`tasks.md`: la parte de optimización (T001–T017) se describe en la spec y en la evidencia de `tests/load/evidencia/`.
Aquí se planifica lo que pidió la revisión: FR-001, FR-002 y DC-01.

## Contexto técnico

- **Entorno de carga local:** `node apps/api/dist/main.js` (`scripts/load-env.mjs`) o `scripts/load-cluster.mjs`
  (`node:cluster`), los dos con `--env-file=.env.load`. `.env.load` se crea desde `.env.load.example` y git lo
  ignora. Corre con `NODE_ENV=development`, no con `production` (ver la spec).
- **Pruebas de integración:** `NODE_ENV=test` (`test/setup/test-env.ts`). `crearAppPrueba` toma el entorno de
  `process.env` más lo que pase cada prueba en `env`, y elige el adaptador con `crearAdaptadorHttp(config)`.
- **Producción (Render):** no define `HTTP_ADAPTER` ni `ENTORNO_CARGA`, así que usa Express.
- **Versiones instaladas:** express 5.3.0, @fastify/cookie 11.1.5 (serializador `cookie` 2.0.2) y
  @nestjs/platform-fastify 12.6.3.

## FR-001 — Guarda de Fastify

1. `env.schema.ts`: nueva variable `ENTORNO_CARGA: siNo(false)`, que solo admite `true`, `false` o vacía.
2. En el `superRefine` del esquema, si `HTTP_ADAPTER === 'fastify'` y `ENTORNO_CARGA` no es `true`, se añade un
   problema sobre `HTTP_ADAPTER` que explica que Fastify solo se permite en el entorno de carga local y que fuera de
   él se usa Express. Como todos los errores de configuración, el mensaje no incluye valores.
3. `main.ts` no cambia: ya llama a `parseEnv` antes de crear conexiones, imprime el `ConfigValidationError` y sale
   con código 1. La API no llega a escuchar.
4. `.env.load.example`: `ENTORNO_CARGA=true` junto a `HTTP_ADAPTER=fastify`. El `.env.load` local de cada
   desarrollador necesita la misma línea, porque `load:env:up` solo lo copia si no existe.
5. `scripts/load-cluster.mjs` y `tests/load/ejecutar-con-evidencia.mjs` añaden `ENTORNO_CARGA` a las variables que
   anotan en la evidencia.
6. La batería de integración con Fastify pasa a correrse con `HTTP_ADAPTER=fastify ENTORNO_CARGA=true`.

**Pruebas**

- Unitarias (`env.schema.spec.ts`):
  - `fastify` sin la marca, con `ENTORNO_CARGA=false` o vacía: error que nombra `HTTP_ADAPTER` y `ENTORNO_CARGA`.
  - `fastify` con `ENTORNO_CARGA=true`: se acepta.
  - `express` o sin la variable: se acepta, con o sin la marca.
  - Un valor de `ENTORNO_CARGA` que no sea `true` ni `false` se rechaza.
- Integración (`test/adaptador-http.e2e-spec.ts`), arrancando la aplicación completa con `crearAppPrueba`:
  - Fastify sin la marca no arranca (`ConfigValidationError`).
  - Fastify con la marca arranca, `GET /health` responde 200 y el adaptador es `fastify`.
  - Express, o sin la variable, arranca con Express.

## FR-002 — Cookie de refresh equivalente

Análisis del código instalado:

| Paso                   | Express 5.3.0 (`res.cookie`)    | Fastify (`cookies.ts` + `@fastify/cookie`)                            |
| ---------------------- | ------------------------------- | --------------------------------------------------------------------- |
| Entrada                | `maxAge` en ms                  | `maxAgeMs` en ms                                                      |
| `Max-Age`              | `Math.floor(maxAge / 1000)`     | `Math.floor(maxAgeMs / 1000)` (`cookie` 2.0.2 exige un entero seguro) |
| `Expires`              | `new Date(Date.now() + maxAge)` | `new Date(Date.now() + maxAgeMs)`                                     |
| Borrar (`clearCookie`) | `Expires` = 1970, sin `Max-Age` | `Expires` = 1970 y `Max-Age=0`                                        |

La conversión es correcta. Al borrar, Fastify añade `Max-Age=0`: el efecto es el mismo (el navegador borra la cookie
en el acto) y no se cambia.

Prueba de integración (`test/adaptador-http.e2e-spec.ts`): una app con Express y otra con Fastify (con la marca),
con una ruta de prueba que llama a `ponerCookieRefresh` y a `borrarCookieRefresh` con fechas fijas, y además el
registro real (`POST /api/v1/auth/register`). Se lee `Set-Cookie` de las dos y se comparan:

- el nombre y el valor;
- `Max-Age` (exacto con fechas fijas, incluidos un resto de 999 ms y un vencimiento ya pasado, que debe dar 0);
- `Expires`, coherente con `Max-Age`;
- `Path`, `HttpOnly`, `Secure` y `SameSite`, y que no haya `Domain`.

Al borrar, las dos cookies deben caducar (`Expires` en 1970) con los mismos atributos.

## DC-01 — Lector de JSON con Fastify

No se cambia el código; queda registrada en la spec como diferencia conocida y como condición antes de usar Fastify
fuera de la carga local.

## Verificación

```powershell
pnpm --filter api test                                   # unitarias
pnpm typecheck; pnpm lint
pnpm test:infra:up
pnpm --filter api test:e2e                               # integración con Express
$env:HTTP_ADAPTER='fastify'; $env:ENTORNO_CARGA='true'; pnpm --filter api test:e2e   # integración con Fastify
```
