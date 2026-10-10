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

Reglas:

- Los secretos solo se escriben en los paneles de Render y Vercel; nunca en el repo.
- `NEXT_PUBLIC_API_URL` se incrusta en el JavaScript **al compilar**: si la cambias, hay que
  redesplegar la web.
- `CORS_ORIGINS` admite varios orígenes separados por comas, sin ruta ni `/` final. Las URLs de
  _preview_ de Vercel no están incluidas, así que en ellas la página mostrará que no puede contactar
  con la API.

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

## Verificación local equivalente

```powershell
# Igual que Render
pnpm install --frozen-lockfile; pnpm --filter @mercado/shared build; pnpm --filter api build
$env:NODE_ENV='production'; $env:CORS_ORIGINS='http://localhost:3000'; node apps/api/dist/main.js

# Igual que Vercel (desde apps/web)
pnpm --filter @mercado/shared build; pnpm build
```
