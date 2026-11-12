# Análisis de reanudación — 2026-11-07

Análisis de solo lectura de la rama `001-auth-usuarios` al retomar el proyecto. No se ha cambiado
código, configuración ni dependencias, ni se ha tocado Supabase, Render o Upstash. Las e2e se
ejecutaron contra el Docker local (`TEST_PG_URL`/`TEST_REDIS_URL` apuntando a 127.0.0.1).

## 1. Resumen

1. Rama `001-auth-usuarios` limpia y sincronizada con su remoto (0/0); va 13 commits por delante de `main` y 0 por detrás. `560e3ac` (H6) está en `origin`.
2. Están hechas las fases 1–8 (92/92 tareas). Faltan la 9 (H7 recuperación), la 10 (H8 perfil) y la 11 (web, despliegue y evidencia): 33 tareas.
3. Pruebas en verde y con las mismas cifras de referencia: API 152, shared 10 y e2e 159. Lint y formato pasan; el lint deja 3 avisos.
4. **`pnpm build` falla**: Next.js 16.4.0 tiene vulnerabilidades críticas (RCE) y `next build` se niega a compilar. Hay que subir a ≥ 16.4.1.
5. Si se fusiona el PR #4 sin más, la API de Render **no arranca**, porque faltan `APP_WEB_URL` y `ORIGIN_SECRET`. Además, el **cambio de rol** puede dejar el sistema sin admins (R11b solo cubre la suspensión).

## 2. Git y PR #4

| Elemento                      | Estado                                                                    |
| ----------------------------- | ------------------------------------------------------------------------- |
| Rama / working tree           | `001-auth-usuarios`, sin cambios ni archivos sin rastrear                 |
| vs `origin/001-auth-usuarios` | 0 por delante · 0 por detrás                                              |
| vs `origin/main`              | 13 por delante · 0 por detrás                                             |
| `560e3ac` en remoto           | Sí (`origin/001-auth-usuarios`)                                           |
| PR #4                         | **Borrador**, `MERGEABLE`/`CLEAN`, head `560e3ac`, 13 commits             |
| Checks del PR #4              | Integración ✅ · Lint, build y test ✅ · Vercel ✅ (todos son de octubre) |
| Descripción del PR            | Desactualizada: marca las fases 2–10 como pendientes                      |

Los checks pasaron antes de que se publicara el aviso de Next.js. Si se vuelven a lanzar, lo más
probable es que fallen el job `Lint, build y test` y el build de Vercel.

## 3. Pruebas: esperado vs. actual

| Paso                             | Esperado | Actual                                                           |
| -------------------------------- | -------- | ---------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | OK       | ✅ OK                                                            |
| `pnpm test:infra:up`             | OK       | ✅ OK (PG 54329, Redis 63799)                                    |
| `pnpm lint`                      | OK       | ✅ OK, con 3 avisos de oxlint                                    |
| `pnpm format:check`              | OK       | ✅ OK                                                            |
| `pnpm build`                     | OK       | ❌ **Falla en `apps/web`** (`SecurityFatalError` de Next 16.4.0) |
| `pnpm test` — API                | 152      | ✅ 152 (36 archivos)                                             |
| `pnpm test` — shared             | 10       | ✅ 10                                                            |
| `pnpm test:e2e`                  | 159      | ✅ 159 (18 archivos, 182 s)                                      |
| `pnpm test:infra:down`           | OK       | ✅ OK                                                            |

- **Causa probable del build:** `next build` consulta los avisos de seguridad del registro npm y
  aborta con 16.4.0 (afectada por GHSA de RCE en Image Optimization y en `use cache`). Es un aviso
  nuevo, no un fallo del código. La API y shared compilan.
- **Avisos de lint:** `politica-suspension.ts:14` (`no-misused-spread`) y `users-suspension.e2e-spec.ts:231,236`.
- **Avisos `WARN [ReadinessService]` en las unitarias:** son errores simulados del test de readiness.
  No hubo conexión real.

## 4. Chuleta de comandos (desde la raíz)

| Para qué                  | Comando                                                                 | Puerto                 |
| ------------------------- | ----------------------------------------------------------------------- | ---------------------- |
| Instalar                  | `pnpm install --frozen-lockfile`                                        | —                      |
| Levantar infra de pruebas | `pnpm test:infra:up`                                                    | PG 54329 · Redis 63799 |
| Bajar infra de pruebas    | `pnpm test:infra:down` (borra los datos)                                | —                      |
| API + web en desarrollo   | `pnpm dev`                                                              | API 4000 · web 3000    |
| Solo API                  | `pnpm --filter @mercado/shared build; pnpm --filter api dev`            | 4000                   |
| Solo web                  | `pnpm --filter web dev`                                                 | 3000                   |
| Unitarias                 | `pnpm test`                                                             | —                      |
| e2e / integración API     | `pnpm test:e2e` (requiere `test:infra:up`)                              | usa 54329 / 63799      |
| Lint / formato            | `pnpm lint` · `pnpm format:check` · `pnpm format`                       | —                      |
| Build                     | `pnpm build`                                                            | —                      |
| Generar migración         | `pnpm --filter api db:generate`                                         | —                      |
| Aplicar migraciones       | `supabase db push` (**CLI no instalada**)                               | —                      |
| Semilla del admin         | `pnpm db:seed-admin` (con `SEED_ADMIN_*` y `DATABASE_URL` en la sesión) | —                      |
| Comprobar conexiones      | `GET http://127.0.0.1:4000/health/ready`                                | 4000                   |

⚠️ **El modo desarrollo usa la nube.** En `apps/api/.env`, `DATABASE_URL` y `SUPABASE_URL` apuntan a
Supabase y `REDIS_URL` a Upstash. `pnpm dev` y `pnpm db:seed-admin` sin variables propias escriben en
esos servicios. No hay un entorno de desarrollo local: la infra de Docker solo la usan las e2e.

## 5. Variables faltantes (solo nombres)

**Local**

- `apps/api/.env`: no define `APP_WEB_URL`, `CORS_ORIGINS`, `EMAIL_PROVIDER` ni `NODE_ENV`. En
  desarrollo son opcionales y tienen valor por defecto. `.env.example` tampoco declara
  `ORIGIN_SECRET`, `COOKIE_SECURE`, `BREVO_*`, `EMAIL_FROM*`, `ARGON2_*`, `AUTH_*` ni `SEED_ADMIN_*`
  (aparecen solo comentadas).
- `apps/web`: no hay `.env.local`, así que falta `NEXT_PUBLIC_API_URL`. La página de estado muestra
  "Falta NEXT_PUBLIC_API_URL".
- Herramienta: Supabase CLI no está instalada. Versiones: Node 24.13.1 (requiere ≥ 24) ✅,
  pnpm 11.10.0 (= `packageManager`) ✅, Docker 29.8.0 ✅.

**Producción, para fusionar el PR #4 sin que la API deje de arrancar**

| Plataforma | Obligatorias ya                                                                                                                                                                                          | Necesarias para que funcione                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Render     | `APP_WEB_URL`, `ORIGIN_SECRET` (≥ 32) — **nuevas**; además de las existentes `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CORS_ORIGINS` | `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `EMAIL_FROM` (si no, los correos solo van al log)      |
| Vercel     | `NEXT_PUBLIC_API_URL`, `ENABLE_EXPERIMENTAL_COREPACK`                                                                                                                                                    | `API_ORIGIN`, `ORIGIN_SECRET` (los usarán el rewrite y `proxy.ts`, que aún no existen; fase 11) |

`render.yaml` no declara las variables nuevas (T118 pendiente). `next.config.ts` no tiene el rewrite
`/api/*` y `apps/web/src/proxy.ts` no existe (T106 y T107). Con el `NODE_ENV=production` de
`startCommand`, la API exige `CORS_ORIGINS`, `APP_WEB_URL` y `ORIGIN_SECRET`
(`apps/api/src/config/env.schema.ts:190`).

## 6. Avance de la spec 001

| Fase | Contenido                            | Hechas | Faltan    |
| ---- | ------------------------------------ | -----: | --------- |
| 1    | Configuración                        |    5/5 | —         |
| 2    | Base común                           |  34/34 | —         |
| 3    | H1 Registro e inicio de sesión       |  15/15 | —         |
| 4    | H2 Permisos por rol                  |    7/7 | —         |
| 5    | H3 Auditoría                         |    5/5 | —         |
| 6    | H4 Cierre y expiración de sesión     |    7/7 | —         |
| 7    | H5 Alta por el admin y admin inicial |  13/13 | —         |
| 8    | H6 Suspensión y reactivación         |    6/6 | —         |
| 9    | H7 Recuperación de contraseña        |    0/5 | T093–T097 |
| 10   | H8 Perfil y cambio de contraseña     |    0/5 | T098–T102 |
| 11   | Pantallas, despliegue y evidencia    |   0/23 | T103–T125 |

**R11b, dos admins que se cambian el rol a la vez:** **no está cubierto.**

- R11b de `research.md` y FR-026 solo tratan la **suspensión**. Esa parte sí está bien resuelta:
  `pg_advisory_xact_lock` en `drizzle-usuarios.repository.ts:159`, llamado antes del
  `FOR UPDATE` en `suspender.use-case.ts:55`, y la e2e
  `users-suspension.e2e-spec.ts:219` ("FR-026 … se suspenden mutuamente a la vez").
- `cambiar-rol.use-case.ts` solo bloquea la fila del usuario destino. No toma el bloqueo común ni
  cuenta los admins activos, y `politica-rol.ts` solo impide cambiarse el rol a uno mismo. Si dos
  admins A y B se degradan mutuamente (ADMIN → COMERCIANTE) a la vez, cada transacción bloquea una
  fila distinta y ambas confirman: quedan **0 admins**. Lo mismo pasa si a la vez A suspende a B y
  B degrada a A, porque la suspensión cuenta como activo a un admin que está siendo degradado.
- No hay prueba de ese caso. FR-024 tampoco exige el invariante, así que es un **hueco de la spec**.
  Según CLAUDE.md, primero se corrige la spec.

## 7. Problemas, por gravedad

1. **Crítico — Next.js 16.4.0 vulnerable** (2 RCE críticas y 1 DoS alta; se corrige con ≥ 16.4.1).
   Rompe `pnpm build` en local y, previsiblemente, en CI y Vercel. La web de Vercel está desplegada
   con esa versión.
2. **Alto — Fusionar el PR #4 tumba la API de Render**: falta definir `APP_WEB_URL` y
   `ORIGIN_SECRET`. La migración `20261011210313_auth_usuarios.sql` tampoco está aplicada en
   Supabase. `/health` respondería `ok`, pero los endpoints de auth fallarían hasta hacer
   `supabase db push`, y la CLI no está instalada.
3. **Alto — Invariante "siempre un admin activo" roto por el cambio de rol** (§6). Afecta a
   permisos, así que hay que revisarlo con el usuario.
4. **Alto — `pnpm audit --prod`: 7 avisos** (2 críticos y 4 altos). Además de `next`: `zod` < 4.6.6
   (instalada 4.6.5), `body-parser` < 2.4.0 y `multer` < 2.5.0 (vía `@nestjs/platform-express`), y
   `qs` ≤ 6.16.0 (moderado).
5. **Medio — El desarrollo local apunta a Supabase/Upstash de la nube** (§4). Cualquier prueba
   manual con `pnpm dev` escribe en datos reales.
6. **Medio — Retraso respecto al plan**: la 001 debía cerrarse el D3 (13 oct), con "login real en
   producción".
7. **Bajo — Documentación desactualizada**: la descripción del PR #4. En `docs/despliegue.md`, la
   "Verificación local equivalente" solo define `NODE_ENV` y `CORS_ORIGINS`, y hoy fallaría sin
   `APP_WEB_URL` y `ORIGIN_SECRET`. El paso 3 de Render describe un `buildCommand` distinto del de
   `render.yaml`.
8. **Bajo — 3 avisos de lint** (§3). No hay TODO/FIXME pendientes.

## 8. Pasos propuestos para cerrar la 001 (sin implementar)

1. **Seguridad:** subir `next` a ≥ 16.4.1 y `zod` a ≥ 4.6.6, revisar NestJS para `body-parser`,
   `multer` y `qs`, y comprobar `pnpm build` y `pnpm audit --prod`. Va en un commit `fix(001)` aparte.
2. **Spec primero (R11b-rol):** ampliar FR-024/FR-026 y research R11b para que _ningún cambio de
   estado ni de rol_ deje el sistema sin admins activos, también con operaciones simultáneas. Añadir
   la tarea y la prueba (`RB/FR-024 … se degradan mutuamente a la vez`). Implementarlo con el mismo
   `bloquearGestionDeEstados` en `CambiarRolUseCase`, y revisarlo con el usuario.
3. **Entorno de desarrollo local:** decidir si `pnpm dev` debe usar el Docker local (por ejemplo con
   un `.env` local apuntando a 54329/63799) y no la nube. Instalar Supabase CLI.
4. **Fase 9 (H7)** y **fase 10 (H8):** T093–T102, con revisión al final de cada fase.
5. **Fase 11:** web (T105–T117), Playwright a 360/412 px, `render.yaml` (T118), Brevo (T119) y las
   variables en Render y Vercel (T120).
6. **Fusión controlada:** definir antes las variables en Render y Vercel, relanzar CI, aplicar
   `supabase db push` justo al fusionar, comprobar `/health/ready`, sembrar el admin (T121–T122),
   recorrer el quickstart (T123–T124) y escribir `docs/evidencias/001.md` (T125). Actualizar la
   descripción del PR #4.
