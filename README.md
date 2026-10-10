# Plataforma Multivendedor para un Mercado de Abastos

Marketplace web donde los comerciantes de un mercado de abastos publican sus productos y los
clientes compran a varios vendedores desde un mismo lugar.

El proyecto se desarrolla con **Spec-Driven Development (SDD)** usando
[Spec Kit](https://github.com/github/spec-kit) (configuración en `.specify/` y `.claude/`).

> Estado actual: **Día 0** — solo estructura base del monorepo, sin lógica de negocio.

## Stack

| Capa          | Tecnología                                                |
| ------------- | --------------------------------------------------------- |
| Frontend      | Next.js (App Router) + TypeScript + Tailwind CSS + ESLint |
| Backend       | NestJS + TypeScript + Vitest + oxlint                     |
| Base de datos | PostgreSQL en Supabase _(pendiente)_                      |
| Caché / colas | Redis _(pendiente)_                                       |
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
│   ├── carga/                # Pruebas de carga
│   └── concurrencia/         # Pruebas de concurrencia
├── .github/workflows/ci.yml  # CI: lint, build y test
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

Pruebas e2e de la API: `pnpm --filter api test:e2e`.

## Variables de entorno

| App        | Variable                    | Descripción                      |
| ---------- | --------------------------- | -------------------------------- |
| `apps/web` | `NEXT_PUBLIC_API_URL`       | URL base de la API               |
| `apps/api` | `PORT`                      | Puerto HTTP (por defecto `4000`) |
| `apps/api` | `DATABASE_URL`              | Cadena de conexión a PostgreSQL  |
| `apps/api` | `SUPABASE_URL`              | URL del proyecto Supabase        |
| `apps/api` | `SUPABASE_ANON_KEY`         | Clave pública de Supabase        |
| `apps/api` | `SUPABASE_SERVICE_ROLE_KEY` | Clave de servicio de Supabase    |
| `apps/api` | `JWT_SECRET`                | Secreto para firmar tokens       |
| `apps/api` | `REDIS_URL`                 | URL de conexión a Redis          |

Los archivos `.env` y `.env.*` están ignorados por git; solo se versionan los `.env.example`.
