# CLAUDE.md

## Proyecto

Plataforma web multivendedor para un mercado de abastos. El cliente compra en varios puestos con un
solo carrito y paga el pedido completo a la plataforma con Mercado Pago (Sandbox en V1); un repartidor verificado
compra en cada puesto (pagando con Yape/Plin o efectivo fuera del sistema) y entrega el pedido.
Se desarrolla con SDD (Spec Kit) y Claude Code como agente principal.

Antes de trabajar, lee:

- Constitución (reglas no negociables): `.specify/memory/constitution.md`
- Ficha maestra (qué se construye, reglas RB-01…RB-12): `docs/00-ficha-maestra/ficha-maestra.md`
- Arquitectura: `docs/00-ficha-maestra/arquitectura.md`, `docs/arquitectura/` y sus ADR
- Plan de 30 días (cuándo y cómo): `docs/00-ficha-maestra/plan-30-dias.md`
- La spec, el plan y las tareas de la funcionalidad en curso: `specs/NNN-nombre/`

## Estructura del monorepo (pnpm workspaces)

| Carpeta                 | Para qué                                                                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`              | Frontend Next.js 16 (App Router, Tailwind, PWA). Puerto 3000                                                                                                           |
| `apps/api`              | Backend NestJS 12. Módulos en `src/modules/<modulo>/{domain,application,infrastructure,presentation}` (entre ellos `orders` e `inventory`, specs 005+006). Puerto 4000 |
| `packages/shared`       | `@mercado/shared`: tipos, enums de estados y esquemas de validación comunes                                                                                            |
| `supabase/migrations`   | Migraciones SQL versionadas (única vía para cambiar el esquema)                                                                                                        |
| `docs/`                 | Ficha maestra, arquitectura y ADR, evidencias (`docs/evidencias/NNN.md`), pruebas                                                                                      |
| `tests/`                | `e2e/` (Playwright), `load/` (k6, solo local; en producción solo smoke), `concurrencia/` (RB-03, RB-04)                                                                |
| `specs/`                | Una carpeta por funcionalidad, generada por Spec Kit                                                                                                                   |
| `.specify/`, `.claude/` | Configuración de Spec Kit. No editar a mano salvo la constitución vía `/speckit-constitution`                                                                          |

## Comandos (desde la raíz)

```powershell
pnpm dev                     # compila shared y levanta web + api
pnpm build                   # compila todo en orden de dependencias
pnpm lint                    # oxlint (api) y ESLint (web)
pnpm test                    # pruebas unitarias (Vitest)
pnpm format                  # Prettier (format:check para solo verificar)
pnpm --filter api test:e2e   # pruebas de integración/e2e de la API
pnpm dev:db:clean-tests      # borra de la BD local los datos de las e2e por patrón de nombre (e2e-*@mail.com, «Sector A/B/cat/e2e N», «Frutas e2e/pedidos N»); nunca la semilla
pnpm dev:seed-market         # sectores, 200 puestos y comerciantes de demostración (Docker local)
pnpm dev:seed-catalog        # categorías y productos de Frutas (FRU-01, FRU-02); requiere dev:seed-market
pnpm load:env:up             # entorno local de carga (Docker 54330/63800, API compilada en 4100); luego load:smoke, load:catalogo, load:flujo (tests/load/README.md)
pnpm dev:seed-orders         # cliente de demostración, stock de FRU-01/02 y productos de ABA-01; requiere dev:seed-catalog (--volumen: ~200 puestos y ~5 000 productos para SC-007)
pnpm --filter api storage:verificar  # prueba manual de Supabase Storage real (apps/api/.env.supabase, ignorado)
pnpm --filter api db:generate  # Drizzle genera supabase/migrations/<timestamp>_*.sql (ADR-006)
supabase db push             # aplica migraciones (solo Supabase CLI)
```

Comprueba conexiones con `GET /health/ready` (PostgreSQL + Redis).

## Flujo SDD por funcionalidad

`/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` →
`/speckit-implement` → pruebas → `/speckit-converge` → evidencia.

- Sin spec, plan y tareas aprobados por el usuario no se escribe código.
- Si el código y la spec difieren, se corrige primero la spec.
- **Implementa por fases:** al terminar cada fase de `tasks.md`, detente, resume lo hecho y espera la
  revisión del usuario antes de seguir.
- Si aparece algo no previsto, detente y propone el cambio en spec/plan.

## Reglas

- Una rama por spec: `NNN-nombre` (ej. `004-inventario`).
- Commits convencionales con número de spec: `feat(004): reserva atómica de stock`.
- Nunca secretos en el repo: solo `.env.example`; los `.env` están ignorados.
- Migraciones solo con Supabase CLI en `supabase/migrations`; nada de cambios manuales en producción.
- Las pruebas no se debilitan, saltan ni borran para que pasen. Las de reglas llevan su id (`"RB-03 ..."`).
- Cualquier cambio en autenticación, permisos, inventario, pagos o máquinas de estado se revisa
  explícitamente con el usuario antes de darlo por bueno.
- `domain/` no importa NestJS, BD ni Redis. Un módulo no toca tablas de otro (única excepción, aprobada: las funciones SQL `crear_pedido` y `cambiar_estado_subpedido`, frontera atómica del stock, RB-03, y las de la spec 009 `tomar_pedido`, `recoger_subpedido`, `entregar_pedido`, `liberar_pedido` y `desbloquear_entrega`, asignación y entrega, que viven en `orders`). Un pedido o subpedido ajeno responde 404, no 403, idéntico al de un id inexistente (RB-01; decisión del usuario).
- PostgreSQL es la fuente de verdad; Redis solo acelera (el sistema sigue siendo correcto sin él).
- CI en verde para fusionar a `main`. Pantallas usables en 360–412 px.

## Entorno

- Windows + PowerShell (usa `Copy-Item`, `Remove-Item`, rutas con `\`; no hay `&&` en PowerShell 5.1).
- Node 24, pnpm 11, TypeScript estricto.

## Frontend

Next.js 16 tiene cambios incompatibles con versiones anteriores. Antes de tocar `apps/web`, lee
`apps/web/AGENTS.md` y la guía correspondiente en `node_modules/next/dist/docs/`.

Convenciones del rediseño (spec 011): componentes base en `apps/web/src/components/ui` y tokens en `globals.css`; el
estado que ve el usuario sale siempre de `estadoVisible()` (`@mercado/shared`) y la etiqueta del puesto de `etiquetaPuesto()` (`apps/web/src/lib/nombre-puesto.ts`, sobre `nombrePuesto()` de `@mercado/shared`); los importes del carrito vienen de `POST /orders/cotizar`, no se suman en el frontend; la auditoría
tiene 71 acciones (`CATEGORIA_EDITADA` incluida). Capturas: `pnpm --filter web exec playwright test -c playwright.capturas.config.ts capturas-011`
(API y web en marcha; salida en `docs/evidencias/011/`).
