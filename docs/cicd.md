# CI/CD

Pipeline de GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)). Cubre el criterio 12:
integración continua en cada PR y despliegue continuo de la API tras fusionar a `main`.

## Diagrama

```mermaid
flowchart LR
    DEV[Desarrollador<br/>rama feat/NNN-nombre] -->|abre PR| PR[Pull request a main]

    subgraph CHECKS["GitHub Actions · en PR y en push a main"]
        direction TB
        CI["Job ci<br/>install → lint → typecheck → formato → build → unit (Vitest)"]
        INT["Job integracion<br/>PostgreSQL 17 + Redis 7 como services<br/>pnpm --filter api test:e2e"]
    end

    PR --> CI
    PR --> INT
    CI -->|verde| OK{¿Checks en verde<br/>y revisión?}
    INT -->|verde| OK
    OK -->|merge| MAIN[(main)]

    MAIN --> V[Vercel<br/>integración Git:<br/>build + deploy de la web]
    MAIN -->|push| CI2["ci + integracion<br/>(de nuevo, sobre main)"]
    CI2 -->|ambos en verde| DEPLOY["Job deploy-api<br/>curl -fsS -X POST $RENDER_DEPLOY_HOOK_URL"]
    DEPLOY --> R[Render<br/>build + start de la API]
    DEPLOY --> SMOKE["Job smoke-api<br/>espera 60 s y reintenta GET /health/ready<br/>hasta ≈ 5 min"]
    R -.->|responde 200| SMOKE
    SMOKE -->|200| LISTO([Producción desplegada])
    SMOKE -->|sin 200| FALLO([Job en rojo: revisar Render])
```

## Qué corre y cuándo

| Job           | Se ejecuta en                                     | Pasos                                                                                                                                                 |
| ------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci`          | PR a `main` y push a `main`                       | `pnpm install --frozen-lockfile` → `lint` (oxlint + ESLint) → `typecheck` (`tsc --noEmit`) → `format:check` → `build` → `test` (unitarias, Vitest)    |
| `integracion` | PR a `main` y push a `main`                       | PostgreSQL 17 y Redis 7 como _services_ (mismos puertos que `docker-compose.test.yml`) → `pnpm --filter api test:e2e` (incluye RB-03 de concurrencia) |
| `deploy-api`  | **Solo** push a `main`, tras `ci` e `integracion` | `curl -fsS -X POST "$RENDER_DEPLOY_HOOK_URL"` (secret del repositorio)                                                                                |
| `smoke-api`   | Tras `deploy-api`                                 | Espera 60 s y reintenta `GET https://api.ayacuchomarket.com/health/ready` (15 intentos × ≈ 20 s) hasta recibir 200                                    |

- **Pruebas E2E del navegador (Playwright)** no están en este pipeline: son lentas y necesitan la web y la API
  levantadas. Se ejecutan a mano (`pnpm test:web:e2e`, `pnpm test:web:e2e:pagos`).
- **Pruebas de carga (k6)** tampoco: van en local ([`tests/load/README.md`](../tests/load/README.md)) para no gastar las cuotas
  gratuitas de Supabase, Upstash ni Render.
- `concurrency` cancela la ejecución anterior de la misma rama en un PR, pero **no** en `main`, para que un push
  posterior no deje a medias el despliegue del anterior.

## Despliegue de cada pieza

| Pieza                    | Cómo se despliega                                                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Web (Vercel)             | Integración Git de Vercel: cada push a `main` construye y publica la web; cada PR genera una vista previa. Vercel no espera a GitHub Actions. |
| API (Render)             | Deploy Hook desde el job `deploy-api`, **después** de que los checks pasan.                                                                   |
| Base de datos (Supabase) | `supabase db push` a mano antes de fusionar un PR con migraciones (ver [`despliegue.md`](despliegue.md)). El pipeline no toca la base.        |

### Configuración necesaria (una sola vez)

1. **Secret** `RENDER_DEPLOY_HOOK_URL` en GitHub: _Settings → Secrets and variables → Actions_ (ya creado). Su valor es
   la URL de Render → servicio `mercado-api` → _Settings → Deploy Hook_. Es un secreto: quien lo tiene puede
   disparar despliegues. Si se filtra, se regenera en Render.
2. **Auto-Deploy de Render en _Off_**: Render → `mercado-api` → _Settings → Build & Deploy → Auto-Deploy → No_.
   Si queda en _Yes_, Render despliega con cada push sin esperar a los checks y el hook provoca un segundo despliegue.
   [`render.yaml`](../render.yaml) ya lo declara `autoDeploy: false`, pero el servicio existente conserva lo que
   tenga en el panel hasta que se cambie allí o se sincronice el Blueprint.
3. **Protección de rama** en `main`: exigir los jobs `Lint, build y test` e `Integración (PostgreSQL + Redis)`.

## Limitaciones conocidas

- **El smoke check comprueba disponibilidad, no versión.** Mientras Render construye (1–3 min), la instancia anterior
  sigue respondiendo 200, así que un 200 inmediato no prueba que la versión nueva ya esté en línea. Por eso se
  espera 60 s antes del primer intento. Para verificar la versión haría falta que `/health` devolviera el commit
  (`RENDER_GIT_COMMIT`), un cambio en la API que queda como mejora.
- El hook **no respeta el filtro de rutas** (`buildFilter`) de `render.yaml`: cada push a `main` redespliega la API,
  incluso si solo cambió la web. Es inocuo, pero consume minutos de build del plan gratuito.
- Si Render tarda más de ≈ 6 min en estar en línea (arranque en frío, build lento), el job `smoke-api` falla aunque
  el despliegue termine bien: se vuelve a ejecutar con _Re-run job_.
- La URL del smoke es `/health/ready` (PostgreSQL + Redis). `/health` es solo _liveness_. El prefijo `/api/v1` no
  aplica a los health checks ([ADR-005](arquitectura/adr/ADR-005-despliegue-y-escalabilidad.md)).
