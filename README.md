# AyacuchoMarket

[![CI](https://github.com/DheanFernandez/mercado_abastos/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DheanFernandez/mercado_abastos/actions/workflows/ci.yml)

Plataforma web multivendedor para un mercado de abastos: el cliente compra a **varios puestos con un solo carrito** y paga
el pedido completo **una sola vez**; un **repartidor** compra en cada puesto y lo entrega.

- **Demo:** <https://www.ayacuchomarket.com> · **API:** <https://api.ayacuchomarket.com>
- **Pagos:** Mercado Pago Checkout Pro en modo **sandbox** (no se mueve dinero real).
- **Documentación clave:** [arquitectura](docs/arquitectura.md) · [requerimientos](docs/requerimientos.md) ·
  [guion de demo](docs/guion-demo.md) · [rúbrica y evidencias](docs/rubrica-evidencias.md) ·
  [resumen para el informe](docs/RESUMEN-PARA-INFORME.md)

## El problema

En un mercado de abastos cada puesto vende por separado. Para armar una compra el cliente recorre varios puestos; los
comerciantes no tienen presencia digital ni control del stock cuando reciben pedidos por mensaje, y nadie garantiza el
cobro ni la entrega. AyacuchoMarket centraliza el catálogo, descuenta el stock sin sobreventa, cobra una sola vez y
coordina la compra en los puestos y la entrega. Detalle: [`docs/requerimientos.md`](docs/requerimientos.md).

## Roles

| Rol             | Qué hace                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cliente**     | Explora tiendas, arma el carrito con productos de varios puestos, paga con Mercado Pago, sigue sus pedidos y dicta el PIN al recibir. Puede usar el asistente de compras con IA |
| **Comerciante** | Gestiona su puesto: tienda y horario, productos, imágenes y stock; marca sus subpedidos como `LISTO`, o los rechaza                                                             |
| **Repartidor**  | Toma pedidos pagados, recoge en cada puesto (`RECOGIDO`) y entrega al cliente con el PIN (`ENTREGADO`)                                                                          |
| **Admin**       | Crea usuarios, sectores, puestos y categorías; supervisa pedidos, reembolsos, el resumen de liquidación y el dashboard                                                          |

## Stack

| Capa              | Tecnología                                                                        |
| ----------------- | --------------------------------------------------------------------------------- |
| Monorepo          | pnpm 11 (workspaces) · Node.js ≥ 24 · TypeScript estricto                         |
| Frontend          | Next.js 16 (App Router) · React 19 · Tailwind CSS 4 · PWA · Vercel                |
| Backend           | NestJS 12 · Drizzle ORM + postgres.js · zod · argon2id · Render                   |
| Datos             | PostgreSQL (Supabase) · Redis 7 (Upstash) con ioredis y BullMQ · Supabase Storage |
| Integraciones     | Mercado Pago (SDK `mercadopago`) · Google Gemini · Brevo (correo)                 |
| Pruebas y calidad | Vitest · Playwright · k6 · oxlint · ESLint · Prettier · GitHub Actions            |
| Dominio           | ayacuchomarket.com en Cloudflare (registro y DNS)                                 |

Versiones exactas: [`docs/RESUMEN-PARA-INFORME.md`](docs/RESUMEN-PARA-INFORME.md#2-stack-y-versiones) y los
`package.json`.

## Arquitectura en resumen

Monolito modular con arquitectura limpia. El navegador solo habla con la web (Vercel); `apps/web/src/proxy.ts` reenvía
`/api/*` a la API (Render). PostgreSQL es la fuente de verdad y las transiciones críticas (crear pedido, pago, entrega)
son funciones SQL con `SELECT … FOR UPDATE`; Redis solo acelera (caché del catálogo, límites de peticiones, cola de
correo).

```mermaid
flowchart LR
    U["Navegador / PWA"] --> W["Web · Next.js (Vercel)"]
    W -->|"/api/* (proxy)"| A["API · NestJS (Render)"]
    A --> P[("PostgreSQL · Supabase")]
    A --> R[("Redis · Upstash")]
    A --> M["Mercado Pago"]
    M -->|webhook| A
    A --> G["Gemini"]
```

Diagramas C4 (contexto, contenedores, módulos), modelo entidad-relación, flujo de compra y decisiones (ADR) en
[`docs/arquitectura.md`](docs/arquitectura.md). Los ADR completos están en [`docs/arquitectura/adr/`](docs/arquitectura/adr/).

## Cómo correrlo en local

Requisitos: **Node.js 24+**, **pnpm 11** (`corepack enable`) y **Docker Desktop** (PostgreSQL y Redis locales).

```powershell
# 1. Dependencias (también compila packages/shared)
pnpm install

# 2. Variables de entorno
Copy-Item apps\web\.env.example apps\web\.env.local
Copy-Item apps\api\.env.example apps\api\.env
# Edita apps\api\.env y define JWT_SECRET (≥ 32 caracteres aleatorios):
# node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"

# 3. Infraestructura local (PostgreSQL 54320 y Redis 63790) y esquema
pnpm dev:infra:up
pnpm dev:db:migrate

# 4. Datos de demostración (opcional, en este orden)
pnpm dev:seed-admin      # administrador local
pnpm dev:seed-market     # sectores, 200 puestos y comerciantes
pnpm dev:seed-catalog    # categorías y productos de Frutas
pnpm dev:seed-orders     # cliente de demostración, stock y productos de ABA-01

# 5. Web (3000) y API (4000) a la vez
pnpm dev
```

- Web: <http://localhost:3000> · API: <http://localhost:4000/health> · estado de PostgreSQL y Redis:
  <http://localhost:4000/health/ready>.
- En local el pago queda **deshabilitado** (`MP_MODO=deshabilitado`) y el correo sale por consola
  (`EMAIL_PROVIDER=console`). Para probar el pago con Mercado Pago sandbox define las variables `MP_*`; ver
  [`docs/despliegue-pagos-008.md`](docs/despliegue-pagos-008.md).
- Las cuentas y contraseñas de demostración las crean los scripts `dev:seed-*` y solo existen en el Docker local
  (ver [`docs/seed-demo.md`](docs/seed-demo.md)).
- En Linux o macOS usa `cp` en lugar de `Copy-Item`.

## Variables de entorno

Los archivos `.env` están ignorados por git; solo se versionan los `.env.example`, que no contienen secretos (los valores
de `apps/api/.env.example` apuntan al Docker local). La API valida todo al arrancar y no inicia si falta alguna variable
obligatoria (nunca muestra sus valores).

| App        | Variable                                                                                             | Para qué                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `apps/web` | `API_ORIGIN`                                                                                         | Origen de la API al que el proxy reenvía `/api/*`                          |
| `apps/web` | `ORIGIN_SECRET`                                                                                      | Secreto compartido con la API (≥ 32 caracteres); obligatorio en producción |
| `apps/api` | `DATABASE_URL`, `REDIS_URL`                                                                          | Conexión a PostgreSQL y Redis                                              |
| `apps/api` | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`                                     | Supabase (Storage); en local bastan valores de relleno                     |
| `apps/api` | `JWT_SECRET`, `ORIGIN_SECRET`                                                                        | Firma de tokens y confianza en la IP real (≥ 32 caracteres)                |
| `apps/api` | `CORS_ORIGINS`, `APP_WEB_URL`                                                                        | Orígenes permitidos y URL pública de la web                                |
| `apps/api` | `EMAIL_PROVIDER`, `BREVO_API_KEY`, `EMAIL_FROM`                                                      | Correo: `console` en local, `brevo` en producción                          |
| `apps/api` | `MP_MODO`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_NOTIFICATION_URL`, `FRONT_URL_PAGO_RESULTADO` | Mercado Pago (`deshabilitado` o `sandbox`)                                 |
| `apps/api` | `ENVIO_TARIFA_FIJA`, `PAGO_EXPIRACION_MIN`, `REPARTIDOR_MAX_ACTIVOS`                                 | Tarifa de envío, vencimiento del pago y tope de pedidos por repartidor     |
| `apps/api` | `GEMINI_API_KEY`, `GEMINI_MODEL`                                                                     | Asistente de IA (opcional)                                                 |
| `apps/api` | `ALMACEN_IMAGENES`, `STORAGE_BUCKET`                                                                 | Imágenes: `memoria` en local, `supabase` en producción                     |
| `apps/api` | `CATALOGO_CACHE`                                                                                     | `on` (por defecto) u `off`, solo para comparar en pruebas de carga         |

El resto (sesiones, límites de peticiones, pool de conexiones, argon2) tiene valores por defecto documentados en
[`apps/api/.env.example`](apps/api/.env.example). Las claves de producción se cargan solo en Render y Vercel
([`docs/despliegue.md`](docs/despliegue.md)).

## Pruebas

| Tipo                                    | Comando                                                                        | Qué cubre                                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Unitarias (Vitest)                      | `pnpm test`                                                                    | Dominio, casos de uso y `packages/shared` (460 + 58 pruebas)                         |
| Integración (PostgreSQL + Redis reales) | `pnpm test:infra:up` y `pnpm test:e2e`                                         | API completa: auth, aislamiento, pedidos, concurrencia, pagos, entrega (863 pruebas) |
| E2E del navegador (Playwright)          | `pnpm test:web:e2e`                                                            | Compra multivendedor, pago, entrega, autenticación (21 pruebas, solo local)          |
| Carga (k6)                              | `pnpm load:env:up`, `pnpm load:smoke`, `pnpm load:catalogo`, `pnpm load:flujo` | Catálogo con y sin caché, flujo del cliente; solo local (en producción, solo smoke)  |

Las pruebas de integración y las unitarias corren en CI. Guía de k6 y cómo reproducirlas:
[`tests/load/README.md`](tests/load/README.md); resultados y capturas: [`docs/evidencias/carga/`](docs/evidencias/carga/README.md).

Otros comandos útiles: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm format:check`.

## CI/CD

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): lint, typecheck, formato, build y pruebas
unitarias; pruebas de integración con PostgreSQL y Redis; y, solo en `main`, despliegue de la API en Render (Deploy Hook) y
smoke check del entorno de producción. Vercel despliega la web desde GitHub. Detalle en [`docs/cicd.md`](docs/cicd.md).
Otros documentos: [escalabilidad](docs/escalabilidad.md) · [caché](docs/cache.md) ·
[dominio, DNS y CDN](docs/dominio-dns-cdn.md) · [despliegue](docs/despliegue.md).

## Metodología: Spec-Driven Development

El proyecto se construyó con **SDD** usando [Spec Kit](https://github.com/github/spec-kit) y Claude Code
(`/speckit-specify` → `clarify` → `plan` → `tasks` → `analyze` → `implement`). Cada funcionalidad tiene su carpeta en
[`specs/`](specs/) con spec, plan, tareas y contratos; las reglas no negociables están en la
[constitución](.specify/memory/constitution.md).

| Spec                                          | Funcionalidad                                        |
| --------------------------------------------- | ---------------------------------------------------- |
| [001](specs/001-auth-usuarios/spec.md)        | Usuarios, autenticación, roles y auditoría           |
| [002](specs/002-mercado-puestos/spec.md)      | Mercado, sectores, puestos, comerciantes y tiendas   |
| [003](specs/003-productos-inventario/spec.md) | Categorías, productos, imágenes e inventario         |
| [005](specs/005-marketplace-pedidos/spec.md)  | Marketplace público, carrito multivendedor y pedidos |
| [008](specs/008-pago-mercadopago/spec.md)     | Pago único con Mercado Pago, expiración y reembolsos |
| [009](specs/009-repartidor-entrega/spec.md)   | Repartidor, recojo con liquidación y entrega con PIN |
| [010](specs/010-dashboard-ia/spec.md)         | Dashboard del admin y asistente de compras con IA    |

La numeración tiene saltos porque algunas specs se fusionaron (004 en 003, 006 en 005, 007 y 011 en 009). Una rama por
spec (`NNN-nombre`) y commits convencionales con el número de spec.

## Estructura de carpetas

```text
.
├── apps/
│   ├── web/                  # Frontend Next.js (puerto 3000), pruebas Playwright en e2e/
│   └── api/                  # Backend NestJS (puerto 4000): src/modules/<módulo>/{domain,application,infrastructure,presentation}
├── packages/
│   └── shared/               # @mercado/shared: tipos, enums de estados y esquemas zod comunes
├── supabase/migrations/      # Migraciones SQL versionadas (única vía para cambiar el esquema)
├── specs/                    # Una carpeta por funcionalidad (Spec Kit)
├── docs/                     # Arquitectura, ADR, despliegue, caché, escalabilidad y evidencias
│   ├── arquitectura.md       #   Diagramas C4, ER, secuencia y ADR resumidos
│   └── evidencias/           #   Capturas y resultados por spec, UI y k6
├── tests/
│   ├── load/                 # Pruebas de carga k6
│   └── concurrencia/         # Índice de las pruebas de concurrencia (viven en apps/api/test)
├── scripts/                  # Utilidades de carga (k6) y semillas
├── .github/workflows/ci.yml  # CI/CD
├── .specify/  .claude/       # Spec Kit
└── docker-compose.{dev,test,load}.yml
```

## Estado y limitaciones

V1 completa para la sustentación: compra multivendedor, pago en sandbox, entrega con PIN, dashboard y asistente de IA.
Las limitaciones conocidas (sandbox, plan gratuito de Render, E2E fuera del CI, etc.) y el trabajo futuro están en
[`docs/RESUMEN-PARA-INFORME.md`](docs/RESUMEN-PARA-INFORME.md#7-limitaciones-conocidas-y-trabajo-futuro).
