# Plataforma Multivendedor para un Mercado de Abastos

[![CI](https://github.com/DheanFernandez/mercado_abastos/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DheanFernandez/mercado_abastos/actions/workflows/ci.yml)

Web: <https://www.ayacuchomarket.com> · API: <https://api.ayacuchomarket.com> · Pipeline: [`docs/cicd.md`](docs/cicd.md) · Escalabilidad: [`docs/escalabilidad.md`](docs/escalabilidad.md)

Marketplace web donde los comerciantes de un mercado de abastos publican sus productos y los
clientes compran a varios vendedores desde un mismo lugar.

El proyecto se desarrolla con **Spec-Driven Development (SDD)** usando
[Spec Kit](https://github.com/github/spec-kit) (configuración en `.specify/` y `.claude/`).

> Estado actual: **Día 1** — API conectada a PostgreSQL (Supabase) y Redis (Upstash), sin lógica de negocio.

## Stack

| Capa          | Tecnología                                                |
| ------------- | --------------------------------------------------------- |
| Frontend      | Next.js (App Router) + TypeScript + Tailwind CSS + ESLint |
| Backend       | NestJS + TypeScript + Vitest + oxlint                     |
| Base de datos | PostgreSQL en Supabase · Drizzle ORM + postgres.js        |
| Caché / colas | Redis en Upstash · ioredis (BullMQ más adelante)          |
| Monorepo      | pnpm workspaces                                           |
| Calidad       | Prettier, TypeScript estricto, GitHub Actions             |

## Estructura de carpetas

```text
.
├── apps/
│   ├── web/                  # Frontend Next.js (puerto 3000)
│   └── api/                  # Backend NestJS (puerto 4000 o $PORT)
├── packages/
│   └── shared/               # Tipos compartidos entre web y api (@mercado/shared)
├── supabase/
│   └── migrations/           # Migraciones SQL de la base de datos
├── docs/
│   ├── 00-ficha-maestra/     # Ficha maestra del proyecto
│   ├── arquitectura/adr/     # Architecture Decision Records
│   ├── evidencias/           # Evidencias de avance
│   └── pruebas/              # Documentación de pruebas
├── tests/
│   ├── e2e/                  # Pruebas end-to-end
│   ├── load/                 # Pruebas de carga (k6): ver tests/load/README.md
│   └── concurrencia/         # Pruebas de concurrencia
├── .github/workflows/ci.yml  # CI/CD: lint, build, test, integración, deploy de la API y smoke
├── .specify/  .claude/       # Spec Kit (no editar a mano)
├── tsconfig.base.json        # Opciones de TypeScript compartidas
└── pnpm-workspace.yaml
```

## Requisitos

- Node.js 24 o superior
- pnpm 11 (`corepack enable` activa la versión fijada en `package.json`)

## Ejecutar en local

```bash
# 1. Instalar dependencias (también compila packages/shared)
pnpm install

# 2. Variables de entorno
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env

# 3. Levantar web y api a la vez
pnpm dev
```

- Web: <http://localhost:3000>
- API: <http://localhost:4000/health> → `{"status":"ok"}`

Si falta o es inválida alguna variable de `apps/api/.env`, la API no arranca y lista qué variables
revisar (nunca muestra sus valores).

### Verificar la conexión a PostgreSQL y Redis

`GET /health` (liveness) solo indica que el proceso responde. `GET /health/ready` (readiness) ejecuta
`SELECT 1` en PostgreSQL y `PING` en Redis, con un timeout de 3 s cada uno:

```powershell
curl.exe -i http://localhost:4000/health/ready
```

- **200** si ambos responden:
  `{"status":"ok","checks":{"database":{"status":"ok","latencyMs":42},"redis":{"status":"ok","latencyMs":35}}}`
- **503** si alguno falla, con `"status":"error"` en el check afectado. El motivo (sin credenciales)
  aparece en la consola de la API como `WARN [ReadinessService] database no disponible: ...`.

### Migraciones

El esquema se define con Drizzle en `apps/api/src/database/schema/` (ver ADR-006):

```powershell
pnpm --filter api db:generate   # genera supabase/migrations/<timestamp>_*.sql (sin conectarse a la BD)
supabase db push                # aplica las migraciones pendientes al proyecto de Supabase enlazado
```

En PowerShell usa `Copy-Item` en lugar de `cp`.

## Scripts (desde la raíz)

| Script              | Qué hace                                              |
| ------------------- | ----------------------------------------------------- |
| `pnpm dev`          | Compila `shared` y levanta `web` y `api` en paralelo  |
| `pnpm build`        | Compila todos los paquetes (en orden de dependencias) |
| `pnpm lint`         | Lint en todos los paquetes                            |
| `pnpm test`         | Pruebas unitarias en todos los paquetes               |
| `pnpm format`       | Formatea el repositorio con Prettier                  |
| `pnpm format:check` | Verifica el formato sin modificar archivos            |

Pruebas e2e de la API: `pnpm --filter api test:e2e`. Ni las pruebas ni la CI necesitan base de datos,
Redis ni archivo `.env`: las dependencias se simulan.

## Variables de entorno

| App        | Variable                    | Descripción                       |
| ---------- | --------------------------- | --------------------------------- |
| `apps/web` | `API_ORIGIN`                | Origen de la API (proxy `/api/*`) |
| `apps/api` | `PORT`                      | Puerto HTTP (por defecto `4000`)  |
| `apps/api` | `DATABASE_URL`              | Cadena de conexión a PostgreSQL   |
| `apps/api` | `SUPABASE_URL`              | URL del proyecto Supabase         |
| `apps/api` | `SUPABASE_ANON_KEY`         | Clave pública de Supabase         |
| `apps/api` | `SUPABASE_SERVICE_ROLE_KEY` | Clave de servicio de Supabase     |
| `apps/api` | `JWT_SECRET`                | Secreto para firmar tokens        |
| `apps/api` | `REDIS_URL`                 | URL de conexión a Redis           |

Los archivos `.env` y `.env.*` están ignorados por git; solo se versionan los `.env.example`.
