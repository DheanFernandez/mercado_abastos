# Pruebas de carga (k6)

Criterio 13. **Las pruebas fuertes se ejecutan solo en local**: producción usa planes gratuitos (Render, Supabase,
Upstash) cuyas cuotas no deben gastarse en pruebas. Contra `https://api.ayacuchomarket.com` solo se permite
`smoke.js` con ≤ 3 VUs y ≤ 30 s; los demás scripts **abortan** antes de enviar una petición.

| Script              | Qué hace                                                                                                    | Dónde        |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | ------------ |
| `smoke.js`          | 1 VU, 30 s: `/health`, `/health/ready`, categorías y productos                                              | local y prod |
| `carga-catalogo.js` | `ramping-vus` 0→50→100 VUs en 4 min sobre los GET públicos del catálogo, _think time_ 1 s                   | solo local   |
| `flujo-cliente.js`  | 20 VUs: login + `/me` + catálogo + detalle + _agregar al carrito_ (`products/lookup`), sin pagos ni pedidos | solo local   |
| `lib/comun.js`      | `BASE_URL`, guard de producción, umbrales, `handleSummary`, contadores `X-Cache`                            | —            |

**Umbrales** (en todos): `http_req_failed < 1 %` y `p(95) < 500 ms` en el catálogo (`endpoint:catalogo`). En remoto
(`smoke:prod`) el p(95) por defecto es 1500 ms, porque suma la red Perú→Render y el TLS; se cambia con `-e P95_MS=…`.
`flujo-cliente` añade `login_duracion p(95) < 1500 ms` (argon2id es costoso a propósito).

**"Agregar al carrito":** el carrito vive en el navegador y la API no tiene endpoint de carrito. Lo único que la web
pide al agregar o abrir el carrito es `GET /marketplace/products/lookup?ids=…` (precio y disponibilidad vigentes de
hasta 50 productos), que es lo que mide el script.

## Requisitos (Windows)

1. **Docker Desktop** en ejecución.
2. **Node 24** y **pnpm 11** (`pnpm install` en la raíz).
3. **k6**: `winget install k6 --source winget` (o `scoop install k6`). Comprueba con `k6 version`.

## Paso a paso

```powershell
# 1. Entorno local: Docker (PostgreSQL 17 + Redis 7), migraciones, semilla y API compilada (node dist/main.js)
pnpm load:env:up

# 2. Humo
pnpm load:smoke

# 3. Carga del catálogo (≈ 4 min)
pnpm load:catalogo

# 4. Flujo del cliente (≈ 2 min)
pnpm load:flujo

# 5. Comparación con y sin caché Redis (≈ 9 min; ver docs/cache.md)
pnpm load:catalogo:con-cache
pnpm load:catalogo:sin-cache
pnpm load:comparar

# 6. Producción: solo el smoke (1 VU, 30 s)
pnpm load:smoke:prod

# 7. Al terminar
pnpm load:env:down
```

`pnpm load:env:up` hace, en orden: `docker compose -f docker-compose.load.yml up -d --wait` →
compila `@mercado/shared` y la API → aplica `supabase/migrations` → siembra (admin, mercado, catálogo, cliente de
prueba y `seed-carga-local`: **20 puestos visibles y ~300 productos activos** con nombres y precios de mercado) →
arranca `node apps/api/dist/main.js` en segundo plano. La primera vez descarga las imágenes de Docker y tarda unos minutos.
Es idempotente: repetirlo no duplica datos.

## Puertos y archivos

| Qué                 | Valor                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------- |
| API                 | `http://localhost:4100` (sin chocar con `pnpm dev`, que usa 4000)                            |
| PostgreSQL / Redis  | `127.0.0.1:54330` / `127.0.0.1:63800` (propios: `docker-compose.load.yml`)                   |
| Variables           | `.env.load` (se crea desde [`.env.load.example`](../../.env.load.example); ignorado por git) |
| Cliente de prueba   | `K6_EMAIL=cliente1@mercado.local`, `K6_PASSWORD=cliente-local-123` (solo Docker local)       |
| Log y PID de la API | `tests/load/resultados/api.log` y `api.pid`                                                  |
| Resultados          | `tests/load/resultados/<script>[-<LABEL>]-<fecha>.json` y `.txt` (ignorados por git)         |

## Decisiones del entorno

- **PostgreSQL en Docker, no `supabase start`.** Las migraciones de `supabase/migrations` son de PostgreSQL estándar
  (las partes de Supabase —`pg_cron`, `storage`— se omiten solas si no existen) y el proyecto ya las aplica así en CI y en
  `pnpm dev`, con el mismo código ([`migraciones.ts`](../../apps/api/src/database/migraciones.ts)). `supabase start` levanta
  unos diez contenedores (Auth, Storage, Studio…) que no intervienen en el catálogo y restan recursos a la medición.
- **`NODE_ENV=development` con `dist` compilado.** Es `node dist/main.js`, no `nest start --watch`. Con
  `NODE_ENV=production` la API exige Mercado Pago en `sandbox`, Supabase Storage y HTTPS (credenciales reales); aquí
  Mercado Pago, Gemini y el correo están desactivados (`MP_MODO=deshabilitado`, claves vacías, `EMAIL_PROVIDER=console`).
- **Límites por IP subidos** (`MARKETPLACE_RL_PUBLICO`, `AUTH_RL_LOGIN`): k6 sale de una sola IP y mediría el 429 en
  lugar de la API. En producción siguen en 120/min y 20/15 min, y por eso allí solo se corre el smoke, a ≈ 0,5 petición/s.
- **Antes de un `load:smoke:prod`**, la primera petición puede tardar ~1 min si Render está dormido: `setup()` espera
  hasta 2 min (`/health`) y esas peticiones no cuentan como errores.

## Comandos útiles

```powershell
node scripts/load-env.mjs api --cache=off        # reinicia solo la API con la caché desactivada (o on)
node scripts/load-env.mjs down --volumes         # además borra los datos de PostgreSQL
k6 run -e BASE_URL=http://localhost:4100 -e K6_EMAIL=... -e K6_PASSWORD=... tests/load/flujo-cliente.js
```
