# Despliegue

API en **Render** (`render.yaml`) y web en **Vercel** (`apps/web/vercel.json`). Las decisiones y los
límites de los planes gratuitos están en [ADR-005](arquitectura/adr/ADR-005-despliegue-y-escalabilidad.md).

```
Navegador ──► Vercel (apps/web, Next.js) ──NEXT_PUBLIC_API_URL──► Render (mercado-api, NestJS)
                                                                  ├─► Supabase (PostgreSQL)
                                                                  └─► Upstash (Redis)
```

Orden recomendado: **1) Render** (para conocer la URL de la API) → **2) Vercel** (con esa URL) →
**3) volver a Render** para poner la URL de Vercel en `CORS_ORIGINS`.

## Variables por plataforma

| Variable                       |   Render (api)   | Vercel (web) | Valor                                                                    |
| ------------------------------ | :--------------: | :----------: | ------------------------------------------------------------------------ |
| `DATABASE_URL`                 |        ✅        |              | Supabase > Connect > **Session pooler** (puerto 5432)                    |
| `REDIS_URL`                    |        ✅        |              | Upstash > Connect > ioredis (`rediss://...`)                             |
| `JWT_SECRET`                   |        ✅        |              | Nuevo, ≥ 32 caracteres; **no** reutilices el de tu `.env` local          |
| `SUPABASE_URL`                 |        ✅        |              | `https://<project-ref>.supabase.co`                                      |
| `SUPABASE_ANON_KEY`            |        ✅        |              | Supabase > Project Settings > API                                        |
| `SUPABASE_SERVICE_ROLE_KEY`    |        ✅        |              | Supabase > Project Settings > API (secreta)                              |
| `CORS_ORIGINS`                 |        ✅        |              | URL de producción de Vercel, p. ej. `https://mercado-abastos.vercel.app` |
| `NODE_VERSION`                 | ya en Blueprint  |              | `24`                                                                     |
| `PORT`                         | la asigna Render |              | No la definas                                                            |
| `NEXT_PUBLIC_API_URL`          |                  |      ✅      | URL de Render, p. ej. `https://mercado-api.onrender.com` (sin `/` final) |
| `ENABLE_EXPERIMENTAL_COREPACK` |                  |      ✅      | `1` (para que Vercel use el pnpm 11 de `packageManager`)                 |

### Variables de la spec 001 (autenticación, correo y auditoría)

**Obligatoria en producción** = con `NODE_ENV=production` la API no arranca sin ella (el log de
Render dice `VARIABLE: falta (obligatoria en producción)`). Las demás tienen un valor por defecto
y solo hay que definirlas para cambiarlo. Detalle de cada una en `apps/api/.env.example`.

> ⚠️ Antes de fusionar la spec 001 a `main`, define en Render `APP_WEB_URL` y `ORIGIN_SECRET`; si
> no, el siguiente despliegue automático fallará al arrancar. Para que lleguen los correos,
> define también `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY` y `EMAIL_FROM`.

| Variable                      | Servicio | Obligatoria en producción          | Por defecto             | Para qué                                                                                   |
| ----------------------------- | :------: | ---------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| `APP_WEB_URL`                 |  Render  | ✅                                 | `http://localhost:3000` | Origen de la web: enlaces de los correos y `Origin` permitido en refresh/logout            |
| `ORIGIN_SECRET`               |  Render  | ✅ (≥ 32 caracteres)               | —                       | Secreto compartido con la web; solo con él se confía en `x-real-ip` (IP real del cliente)  |
| `ORIGIN_SECRET`               |  Vercel  | ✅ (mismo valor que en Render)     | —                       | `proxy.ts` lo añade a `/api/*` (desde la fase 11)                                          |
| `API_ORIGIN`                  |  Vercel  | ✅                                 | —                       | Destino del rewrite `/api/*` → Render, p. ej. `https://mercado-api.onrender.com` (fase 11) |
| `EMAIL_PROVIDER`              |  Render  | En la práctica sí: `brevo`         | `console`               | `console` solo escribe el correo en el log                                                 |
| `BREVO_API_KEY`               |  Render  | ✅ si `EMAIL_PROVIDER=brevo`       | —                       | Brevo > SMTP & API > API Keys (secreta)                                                    |
| `EMAIL_FROM`                  |  Render  | ✅ si `EMAIL_PROVIDER=brevo`       | —                       | Remitente verificado en Brevo                                                              |
| `EMAIL_FROM_NAME`             |  Render  |                                    | `Mercado de Abastos`    | Nombre del remitente                                                                       |
| `COOKIE_SECURE`               |  Render  | No definir (debe quedar en `true`) | `true`                  | `false` solo en desarrollo si el navegador rechaza cookies `Secure` en `http://localhost`  |
| `ARGON2_MEMORY_KIB`           |  Render  |                                    | `19456`                 | argon2id; la API rechaza valores bajo el mínimo de OWASP                                   |
| `ARGON2_TIME_COST`            |  Render  |                                    | `2`                     | ídem                                                                                       |
| `ARGON2_PARALLELISM`          |  Render  |                                    | `1`                     | ídem                                                                                       |
| `AUTH_ACCESS_TTL_SECONDS`     |  Render  |                                    | `900` (15 min)          | Validez del access token                                                                   |
| `AUTH_IDLE_ADMIN_SECONDS`     |  Render  |                                    | `1800` (30 min)         | Inactividad máxima del admin (FR-015)                                                      |
| `AUTH_IDLE_DEFAULT_SECONDS`   |  Render  |                                    | `604800` (7 días)       | Inactividad máxima del resto de roles                                                      |
| `AUTH_SESSION_MAX_SECONDS`    |  Render  |                                    | `2592000` (30 días)     | Duración máxima absoluta de una sesión                                                     |
| `AUTH_REFRESH_GRACE_SECONDS`  |  Render  |                                    | `20`                    | Margen para dos refrescos simultáneos sin revocar la sesión                                |
| `AUTH_LOCK_MAX_FAILURES`      |  Render  |                                    | `5`                     | Fallos seguidos que bloquean un email (FR-010)                                             |
| `AUTH_LOCK_SECONDS`           |  Render  |                                    | `900` (15 min)          | Ventana de fallos y duración del bloqueo                                                   |
| `AUTH_ACTIVATION_TTL_SECONDS` |  Render  |                                    | `259200` (72 h)         | Validez del enlace de activación                                                           |
| `AUTH_RECOVERY_TTL_SECONDS`   |  Render  |                                    | `1800` (30 min)         | Validez del enlace de recuperación                                                         |
| `AUTH_RL_REGISTRO`            |  Render  |                                    | `5/3600`                | Límite por IP, `peticiones/segundos` (FR-011)                                              |
| `AUTH_RL_LOGIN`               |  Render  |                                    | `20/900`                | ídem                                                                                       |
| `AUTH_RL_REFRESH`             |  Render  |                                    | `120/900`               | ídem                                                                                       |
| `AUTH_RL_LOGOUT`              |  Render  |                                    | `60/900`                | ídem                                                                                       |
| `AUTH_RL_RECUPERACION`        |  Render  |                                    | `5/3600`                | ídem                                                                                       |
| `AUTH_RL_TOKEN`               |  Render  |                                    | `10/3600`               | ídem, para activación y restablecimiento                                                   |

`render.yaml` se actualizará en la fase 11 de la spec 001 para declarar con `sync: false` las
variables secretas u obligatorias de esta tabla.

Reglas:

- Los secretos solo se escriben en los paneles de Render y Vercel; nunca en el repo.
- `NEXT_PUBLIC_API_URL` se incrusta en el JavaScript **al compilar**: si la cambias, hay que
  redesplegar la web.
- `CORS_ORIGINS` admite varios orígenes separados por comas, sin ruta ni `/` final. Las URLs de
  _preview_ de Vercel no están incluidas, así que en ellas la página mostrará que no puede contactar
  con la API.

## 0. Desarrollo local (Docker, sin tocar la nube)

`pnpm dev` usa solo el Docker de `docker-compose.dev.yml`: PostgreSQL 17 en `127.0.0.1:54320` (BD
`mercado_dev`) y Redis 7 en `127.0.0.1:63790`, con volúmenes persistentes. Es independiente del
Docker de las pruebas (`docker-compose.test.yml`, puertos 54329/63799, datos desechables). El
`apps/api/.env` local **no** lleva credenciales de Supabase ni Upstash: esas solo están en Render.

La primera vez, copia los ejemplos y pon un `JWT_SECRET` propio en `apps/api/.env`:

```powershell
Copy-Item appspi\.env.example appspi\.env
Copy-Item apps\web\.env.example apps\web\.env.local
```

Arranque (desde la raíz):

```powershell
pnpm install
pnpm dev:infra:up        # PostgreSQL + Redis locales, espera a que estén sanos
pnpm dev:db:migrate      # aplica supabase/migrations pendientes (idempotente)
pnpm dev:seed-admin      # admin@mercado.local / admin-local-123 (idempotente)
pnpm dev                 # API en 127.0.0.1:4000 y web en 127.0.0.1:3000
```

Comprueba `http://127.0.0.1:4000/health/ready`: debe responder `ok` con `database` y `redis` en
`up`. Usa `127.0.0.1` y no `localhost` en Windows (evita que se intente IPv6 primero).

- `pnpm dev:infra:down` para los contenedores y **conserva** los datos. Para empezar de cero:
  `docker compose -f docker-compose.dev.yml down -v`.
- `dev:db:migrate` usa el mismo código que el `globalSetup` de las e2e y registra lo aplicado en
  `supabase_migrations.schema_migrations`, como Supabase CLI. Tras añadir una migración, vuelve a
  ejecutarlo.
- `dev:db:migrate` y `dev:seed-admin` **se niegan a ejecutarse** si `DATABASE_URL` no apunta a
  `127.0.0.1`/`localhost`. Contra Supabase se usan `supabase db push` y `pnpm db:seed-admin`
  (sección 4).
- Los correos de activación y recuperación se escriben en el log de la API (`EMAIL_PROVIDER=console`).
- `dev:seed-admin` acepta `SEED_ADMIN_*` en la terminal para otro email o contraseña.

## 1. API en Render

1. Render > **New** > **Blueprint** > conecta el repositorio de GitHub. Render lee `render.yaml` y
   propone el servicio `mercado-api` (Node, Virginia, plan Free, rama `main`).
2. Render pide los valores de las variables marcadas con `sync: false`. Rellénalas según la tabla. Para
   `CORS_ORIGINS`, si aún no tienes la URL de Vercel, pon de momento `http://localhost:3000`.
3. **Apply**. El build ejecuta:
   ```
   corepack enable pnpm && pnpm install --frozen-lockfile
   pnpm --filter @mercado/shared build && pnpm --filter api build
   ```
   y arranca con `NODE_ENV=production node apps/api/dist/main.js`, escuchando en `0.0.0.0:$PORT`.
4. Comprueba:
   - `https://<servicio>.onrender.com/health` → `{"status":"ok"}` (es el health check de Render).
   - `https://<servicio>.onrender.com/health/ready` → `200` con `database` y `redis` en `ok`.
5. Si el deploy falla al arrancar, el log de Render muestra
   `Configuración inválida ... - VARIABLE: motivo` con el nombre de la variable (nunca su valor).

Notas:

- Cada push a `main` que toque `apps/api`, `packages/shared` o la configuración del monorepo
  redespliega (`autoDeploy` + `buildFilter`). Los cambios solo de la web no redespliegan la API.
- **Plan Free:** la instancia se duerme tras ~15 min sin tráfico y tarda decenas de segundos en
  despertar. La web muestra "Despertando el servidor…" y reintenta. Antes del piloto (D27), pasar a un
  plan de pago (ver ADR-005).
- Supabase Free permite conexiones IPv4 por el **pooler**; la conexión directa
  (`db.<ref>.supabase.co`) es solo IPv6 y falla desde Render.

## 2. Web en Vercel

1. Vercel > **Add New** > **Project** > importa el mismo repositorio.
2. **Root Directory:** `apps/web`. Framework: Next.js (se detecta). Deja activada la opción
   _Include files outside the root directory in the Build Step_ (viene por defecto): la web necesita
   `packages/shared`, `tsconfig.base.json` y el `pnpm-lock.yaml` de la raíz.
3. **Environment Variables** (Production, y también Preview si quieres):
   `NEXT_PUBLIC_API_URL` y `ENABLE_EXPERIMENTAL_COREPACK=1`.
4. **Deploy**. Los comandos vienen de `apps/web/vercel.json`:
   - install: `pnpm install --frozen-lockfile` (pnpm detecta el workspace y lo instala completo);
   - build: `pnpm --filter @mercado/shared build && pnpm build` (compila los tipos compartidos antes
     de `next build`).
5. Abre la URL de producción: debe mostrar API, base de datos y Redis en verde con su latencia.

## 3. Cerrar el círculo (CORS)

1. Copia el dominio de producción de Vercel (p. ej. `https://mercado-abastos.vercel.app`).
2. Render > `mercado-api` > **Environment** > `CORS_ORIGINS` = ese dominio (y el dominio propio
   cuando exista, separado por coma) > **Save, rebuild and deploy**.
3. Recarga la web desde el celular. Si la API responde pero la página dice que no puede contactarla,
   revisa `CORS_ORIGINS`: el origen debe coincidir exactamente (esquema, dominio y puerto).

## 4. Admin inicial en Supabase (una sola vez)

El primer admin no se crea desde la web (FR-023): lo crea el script `db:seed-admin` desde tu equipo,
contra la base de datos de Supabase. Es idempotente: si ya existe una cuenta con ese email, no la
duplica ni cambia su contraseña. Deja un registro `USUARIO_CREADO` (`details.via = "seed"`) en
`audit_log` y nunca escribe la contraseña en la salida ni en los logs.

1. Aplica antes las migraciones: `supabase db push`.
2. En PowerShell, desde la raíz del repo, define las variables **solo en esa terminal** (tienen
   prioridad sobre `apps/api/.env`, que no se modifica y sigue apuntando al Docker local). Abre una
   terminal nueva para esto y ciérrala al terminar; no ejecutes `pnpm dev` en ella:

   ```powershell
   $env:DATABASE_URL = 'postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres'
   $env:SEED_ADMIN_EMAIL = 'admin@tu-dominio.pe'
   $env:SEED_ADMIN_NAME = 'Nombre del admin'
   $env:SEED_ADMIN_PHONE = '987654321'
   $env:SEED_ADMIN_PASSWORD = Read-Host 'Contraseña del admin (8 a 128 caracteres)'
   pnpm db:seed-admin
   Remove-Item Env:SEED_ADMIN_PASSWORD, Env:DATABASE_URL
   ```

   `DATABASE_URL` es la del **Session pooler** (la misma que en Render): sustituye `<...>` completo y
   codifica los caracteres especiales de la contraseña (`@` → `%40`, `#` → `%23`, `/` → `%2F`,
   `:` → `%3A`). Como el `.env` local no define `SEED_ADMIN_*`, si olvidas alguna el script falla
   sin tocar nada en vez de usar un valor local. El script solo usa
   `DATABASE_URL`, las `SEED_ADMIN_*` y, si las defines, `ARGON2_*` (por defecto, los mínimos de
   OWASP); no exige `REDIS_URL`, `JWT_SECRET` ni las demás variables de la API, y no se conecta a
   Redis.

3. Salida esperada: `Admin inicial creado: admin@tu-dominio.pe (id ...)`. Si lo ejecutas otra vez:
   `El admin ... ya existía: no se cambió nada.` Termina con código 1, sin modificar nada, si falta o
   es inválida alguna variable (la nombra sin mostrar su valor) o si el email ya pertenece a una
   cuenta con otro rol (usa otro `SEED_ADMIN_EMAIL`).
4. Inicia sesión en la web con ese email y contraseña. Los demás admins, comerciantes y repartidores
   se crean desde la web con su enlace de activación.

## Verificación local equivalente

```powershell
# Igual que Render
pnpm install --frozen-lockfile; pnpm --filter @mercado/shared build; pnpm --filter api build
$env:NODE_ENV='production'; $env:CORS_ORIGINS='http://localhost:3000'; node apps/api/dist/main.js

# Igual que Vercel (desde apps/web)
pnpm --filter @mercado/shared build; pnpm build
```
