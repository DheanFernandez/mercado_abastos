# Resumen para el informe final

Cifras reales del proyecto para copiar al informe y a la presentación. Cada número indica de dónde sale; los de pruebas
vienen de la ejecución de CI en `main` (run #77, merge del PR #24) y los de k6 de `docs/evidencias/carga/`.

## 1. URLs

| Qué              | URL                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------- |
| Web (producción) | https://www.ayacuchomarket.com (`ayacuchomarket.com` redirige con 308)                      |
| API (producción) | https://api.ayacuchomarket.com · health: `/health` y `/health/ready` · rutas bajo `/api/v1` |
| Repositorio      | https://github.com/DheanFernandez/mercado_abastos (privado)                                 |
| CI/CD            | https://github.com/DheanFernandez/mercado_abastos/actions                                   |

## 2. Stack y versiones

| Capa               | Tecnología (versión de `package.json`)                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Runtime / monorepo | Node.js ≥ 24 · pnpm 11.10.0 (workspaces) · TypeScript estricto (api y shared 6.x, web 5.x)                       |
| Frontend           | Next.js 16.4.5 (App Router) · React 19.3.0 · Tailwind CSS 4 · PWA · despliegue en Vercel                         |
| Backend            | NestJS 12.4 · Drizzle ORM 0.45 + postgres.js 3.4 · zod 4.6 · argon2id (`@node-rs/argon2`) · despliegue en Render |
| Datos              | PostgreSQL (Supabase; 17 en Docker local) · Redis 7 (Upstash) con ioredis 6 y BullMQ 6                           |
| Pagos              | Mercado Pago Checkout Pro, SDK `mercadopago` 3.6.2 (sandbox)                                                     |
| IA                 | Google Gemini (modelo flash-lite configurable con `GEMINI_MODEL`)                                                |
| Correo             | Brevo (en local, correo por consola)                                                                             |
| Pruebas            | Vitest 4.1 (unitarias e integración) · Playwright 1.65 (e2e) · k6 (carga)                                        |
| Calidad / CI       | oxlint (api), ESLint (web), Prettier, GitHub Actions                                                             |
| Dominio            | ayacuchomarket.com en Cloudflare (registro y DNS)                                                                |

## 3. Tamaño del proyecto

| Métrica                               | Valor                                                                                                           | Fuente                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Specs (SDD)                           | 7 carpetas: 001, 002, 003, 005, 008, 009, 010 (las antiguas 004, 006, 007 y 011 se fusionaron)                  | `specs/`                            |
| Requerimientos funcionales (`FR-nnn`) | 175 (001: 44, 002: 34, 003: 30, 005: 27, 008: 23, 009: 17)                                                      | `specs/*/spec.md`                   |
| Tareas planificadas                   | 460 en `tasks.md` (438 marcadas como hechas, 22 sin marcar)                                                     | `specs/*/tasks.md`                  |
| ADR                                   | 9                                                                                                               | `docs/arquitectura/adr/`            |
| Módulos del backend                   | 10: `auth`, `market`, `catalog`, `inventory`, `orders`, `payments`, `notifications`, `audit`, `dashboard`, `ai` | `apps/api/src/modules/`             |
| Endpoints HTTP                        | 88 (86 en `/api/v1` + `/health` y `/health/ready`), en 21 controladores                                         | `apps/api/src/**/*.controller.ts`   |
| Tablas                                | 22, todas con RLS activado                                                                                      | `supabase/migrations/`              |
| Migraciones                           | 7 (51 índices; 28 funciones SQL, entre ellas las fronteras atómicas de stock, pago y entrega)                   | `supabase/migrations/`              |
| Pantallas web (rutas `page.tsx`)      | 34                                                                                                              | `apps/web/src/app/`                 |
| Roles                                 | 4: `CLIENTE`, `COMERCIANTE`, `REPARTIDOR`, `ADMIN`                                                              | `packages/shared/src/auth/enums.ts` |
| Commits en el historial               | 151 (a 2026-12-01)                                                                                              | `git log`                           |
| Archivos versionados                  | 1 045                                                                                                           | `git ls-files`                      |

Los 34 `page.tsx` incluyen la raíz y las pantallas de los cuatro roles y de las cuentas.

## 4. Pruebas

| Tipo                                          |  Archivos |   Pruebas | Dónde corre                           | Ubicación                              |
| --------------------------------------------- | --------: | --------: | ------------------------------------- | -------------------------------------- |
| Unitarias — API                               |        78 |       460 | CI (job «Lint, build y test»)         | `apps/api/src/**/*.spec.ts`            |
| Unitarias — `shared`                          |         7 |        58 | CI (mismo job)                        | `packages/shared/src/**/*.spec.ts`     |
| Integración — API (PostgreSQL + Redis reales) |        65 |       863 | CI (job «Integración»)                | `apps/api/test/*.e2e-spec.ts`          |
| **Total en CI**                               |   **150** | **1 381** |                                       | Todas en verde en el run #77 de `main` |
| E2E del navegador (Playwright)                |         8 |        21 | Solo local                            | `apps/web/e2e/*.spec.ts`               |
| Carga (k6)                                    | 3 scripts |         — | Solo local (en producción solo smoke) | `tests/load/`                          |

Las pruebas de reglas de negocio llevan su id en el nombre (`RB-01`, `RB-03`…). `apps/api/test/arquitectura.spec.ts`
verifica que `domain/` no importe NestJS, BD, Redis ni BullMQ. El conteo de pruebas viene de los resúmenes de Vitest del
CI (capturas `docs/evidencias/carga/capturas/08` y `09`); el de Playwright, de contar los `test(...)` de cada archivo (no se
ejecutan en CI).

## 5. Pruebas de carga con k6

Entorno: API compilada (`node dist/main.js`) en una máquina de desarrollo con Windows 11, PostgreSQL 17 y Redis 7 en Docker,
con la semilla de carga (20 puestos, 307 productos activos). Las cifras sirven para **comparar** configuraciones, no como
capacidad de producción (Render gratuito es mucho más pequeño). Umbrales de todos los scripts: `http_req_failed < 1 %` y
`p(95) < 500 ms` en el catálogo.

### 5.1 Catálogo con 100 usuarios virtuales (rampa 0→50→100 en 4 min)

Segunda tanda de corridas (la más reciente; archivos `*22-46-44*` y `*22-53-32*`, comparación en
`docs/evidencias/carga/comparacion-cache-2-corrida.md`):

| Métrica                     |                          Con caché Redis | Sin caché (`CATALOGO_CACHE=off`) |
| --------------------------- | ---------------------------------------: | -------------------------------: |
| Peticiones totales          |                                   39 756 |                           48 828 |
| Rendimiento                 |                              165,0 req/s |                      202,6 req/s |
| Errores (`http_req_failed`) |                                   0,00 % |                           0,00 % |
| Latencia mediana            |                                  22,0 ms |                          31,7 ms |
| Latencia media              |                                 106,1 ms |                          41,1 ms |
| Latencia p(90)              |                                 314,7 ms |                          87,5 ms |
| **Latencia p(95)**          |                             **542,4 ms** |                     **110,0 ms** |
| Latencia máxima             |                                 3 202 ms |                           257 ms |
| `X-Cache`                   |                    29 562 HIT · 255 MISS |                    36 621 BYPASS |
| Umbral `p(95) < 500 ms`     | **No cumplido** (k6 salió con código 99) |                         Cumplido |

- **Caché:** 29 562 de 39 756 peticiones fueron `HIT` (**74 %** de todas las peticiones; 99 % de las cacheables, porque
  el detalle de producto y el `lookup` del carrito no se cachean a propósito).
- **Lectura honesta:** en esta corrida la caché **no** mejoró la latencia: mediana algo menor, pero p(90) y p(95) peores
  y un máximo de 3,2 s; la configuración sin caché dio p(95) 110 ms. No se diagnosticó la causa de esas colas largas
  (la primera tanda, abajo, mostró lo contrario). Lo que sí se sostiene en ambas: **0 % de errores** y que la mayoría de
  las lecturas del catálogo se sirven sin tocar PostgreSQL.

Primera tanda (archivos `*22-03-14*` y `*22-07-26*`, `docs/evidencias/carga/comparacion-cache.md`), misma configuración:

| Métrica            |             Con caché |     Sin caché |
| ------------------ | --------------------: | ------------: |
| Peticiones totales |                52 908 |        45 676 |
| Rendimiento        |           219,6 req/s |   190,2 req/s |
| Errores            |                0,00 % |        0,00 % |
| Mediana            |               11,1 ms |       58,5 ms |
| p(95)              |               60,7 ms |      141,0 ms |
| `X-Cache`          | 39 520 HIT · 161 MISS | 34 257 BYPASS |

La diferencia entre tandas con idéntica configuración (p(95) con caché 60,7 ms frente a 542,4 ms) muestra que las
mediciones en el equipo de desarrollo son ruidosas; para el informe conviene presentar **ambas** y no solo la favorable.

### 5.2 Otras corridas

| Prueba                                  | Resultado                                                                                                                                                           | Evidencia                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Flujo de cliente, 20 VUs, 2 min (local) | 9 797 peticiones, 81,1 req/s, 0 % de errores, p(95) 33,7 ms; login (argon2id) p(95) 98,5 ms                                                                         | `docs/evidencias/carga/flujo-cliente-2026-12-01T22-42-15.txt` |
| Smoke local, 1 VU, 30 s                 | 121 peticiones, 120 checks al 100 %, 0 % de errores, p(95) 10,5 ms                                                                                                  | `docs/evidencias/carga/smoke-2026-12-01T22-39-23.txt`         |
| Smoke contra producción, 1 VU           | 31 peticiones, 28 checks al 100 %, 0 % de errores; catálogo p(95) 249,7 ms. El p(95) global fue 11,45 s y el máximo 20 s por el arranque en frío de Render gratuito | `docs/evidencias/carga/smoke-2026-12-01T22-56-30.txt`         |

En producción solo se ejecuta el smoke (≤ 3 VUs, ≤ 30 s); los demás scripts abortan si `BASE_URL` es remota.

## 6. Pruebas de las reglas críticas

- **Sin sobreventa (RB-03):** 20 peticiones simultáneas sobre un stock de 5 dan 5 pedidos y 15 `409 STOCK_INSUFICIENTE`
  (`apps/api/test/pedidos-concurrencia.e2e-spec.ts`); 10 peticiones con la misma `Idempotency-Key` crean un solo pedido
  (`pedidos-idempotencia.e2e-spec.ts`); concurrencia de pagos en `pagos-concurrencia.e2e-spec.ts`.
- **Aislamiento (RB-01):** `rb01-pedidos.e2e-spec.ts` y `rb01-aislamiento.e2e-spec.ts` (recurso ajeno = 404).
- **Pago y entrega:** `entrega-repartidor.e2e-spec.ts` (tomar, recoger, entregar con PIN) y, en el navegador,
  `apps/web/e2e/pago-mercadopago.spec.ts` y `entrega-repartidor.spec.ts`.

## 7. Limitaciones conocidas y trabajo futuro

### Limitaciones

1. **Pagos solo en sandbox.** No se cobra dinero real. El repartidor paga a los puestos fuera del sistema; la
   «liquidación» es un registro interno, no una transferencia.
2. **Infraestructura gratuita.** Render gratuito duerme: la primera petición tarda ~20 s (smoke de producción: máximo
   20 s). Los límites de Supabase, Upstash y Render condicionan la carga que se puede probar en producción.
3. **k6 con variabilidad.** Las pruebas fuertes son solo locales; en la corrida de 100 VUs con caché el umbral de
   `p(95)` no se cumplió (542 ms) y la causa no se investigó (sección 5.1).
4. **E2E de navegador fuera del CI.** Las 21 pruebas de Playwright se ejecutan a mano; el CI cubre unitarias e
   integración de la API.
5. **Cloudflare solo como registro y DNS.** No hay CDN ni protección delante de la API; el CDN es el de Vercel (solo web).
6. **Diseño original no construido.** No hay WebSocket ni notificaciones en tiempo real, ni módulos de incidencias,
   reclamos o verificación documental de repartidores; la expiración de pedidos usa `pg_cron` y no BullMQ.
7. **Cola BullMQ solo de correo**, con el worker en el mismo proceso de la API.
8. **Despliegue.** El smoke check verifica disponibilidad, no la versión desplegada; el Deploy Hook redespliega la API en
   cada push a `main` aunque solo cambie la web (`docs/cicd.md`). Las acciones de GitHub muestran avisos de
   obsolescencia de Node 20.
9. **Documentación de pruebas de concurrencia.** `tests/concurrencia/README.md` aún lista RB-04 (doble reserva de
   repartidor) como pendiente; la atomicidad de «tomar pedido» está implementada en SQL (`tomar_pedido`) y cubierta por
   `entrega-repartidor.e2e-spec.ts`, pero no hay una prueba de concurrencia dedicada.
10. **Tareas sin cerrar.** 22 casillas de `tasks.md` siguen sin marcar (001: 7, 003: 1, 005: 7, 008: 7).
11. **Idioma y alcance.** Interfaz solo en español y piloto de un mercado.

### Trabajo futuro

- Pasar de sandbox a producción de Mercado Pago y automatizar el pago a puestos y repartidores.
- Ejecutar Playwright en CI y añadir k6 contra un entorno de preproducción.
- Réplicas de lectura, particionado de tablas que solo crecen y pooler en modo transacción
  (`docs/escalabilidad.md`, «Trabajo futuro»).
- Notificaciones en tiempo real (WebSocket) y notificaciones push a la PWA.
- Que `/health` devuelva el commit desplegado y que el smoke check verifique la versión.
- CDN delante de la API y plan de pago en Render para evitar el arranque en frío.
- Módulos de incidencias/reclamos y verificación de repartidores.

## 8. Dónde está cada cosa

- Visión general y cómo ejecutar: [`README.md`](../README.md)
- Arquitectura (C4, ER, secuencia, ADR): [`docs/arquitectura.md`](arquitectura.md)
- Requerimientos por spec: [`docs/requerimientos.md`](requerimientos.md)
- Rúbrica y evidencias: [`docs/rubrica-evidencias.md`](rubrica-evidencias.md)
- Guion de la demo: [`docs/guion-demo.md`](guion-demo.md)
- k6: [`tests/load/README.md`](../tests/load/README.md) y [`docs/evidencias/carga/README.md`](evidencias/carga/README.md)
