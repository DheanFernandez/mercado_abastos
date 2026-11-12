# Implementation Plan: Mercado, puestos, comerciantes y tiendas virtuales

**Branch**: `002-mercado-puestos` | **Date**: 2026-11-11 | **Spec**: [spec.md](spec.md) | **Estado**: Aprobado (2026-11-11), incluidas las dos excepciones al principio II

**Input**: Feature specification from `specs/002-mercado-puestos/spec.md`

## Summary

El admin organiza el mercado en sectores y puestos (código único, sector + número, estado ACTIVO /
INACTIVO / SUSPENDIDO), consulta el plano digital (lista agrupada por sector) y asocia a cada puesto un
único comerciante (ADR-007). Cada puesto tiene una tienda virtual que su comerciante edita (nombre,
descripción, horario informativo) y abre o cierra a mano. RB-01: un comerciante solo ve y toca sus puestos;
lo ajeno o inexistente responde 403 idéntico y se audita.

Enfoque técnico ([research.md](research.md)):

- **Módulo nuevo `market`** con cinco tablas propias, arquitectura limpia y máquina de estados del puesto en
  `domain` (R1, R8).
- **Relación con `auth` en un solo sentido** (`market → auth`): `auth` expone `DirectorioUsuarios` (rol,
  estado, nombre y email; bloqueo de la fila del usuario) y un `RegistroRestriccionesRol` en el que `market`
  registra la regla de FR-016 (R2).
- **RB-01 en la consulta:** rutas del comerciante separadas (`/me/stalls`) y búsqueda del puesto filtrada por
  comerciante, con `FOR UPDATE` en escrituras, a través de un único servicio `AccesoPuestos` (R4).
- **Invariantes bajo concurrencia:** bloqueo de la fila del puesto en toda escritura, orden de bloqueos
  usuario → puesto, `CHECK` activo ⇒ comerciante e índice único parcial de asociación vigente (R5).
- **"Cuenta como abierta"** se calcula al leer con el estado de la cuenta del comerciante; la suspensión de
  la 001 no modifica datos de `market` (R6).
- **Patrones de la 001:** `RolesGuard` + `AccesoDenegadoFilter`, `Transacciones` + `AuditRecorder` con `tx`,
  `ErrorDominio` → formato uniforme, esquemas zod en `@mercado/shared`.

## Technical Context

**Language/Version**: TypeScript 6 (modo estricto) sobre Node.js 24; ESM.

**Primary Dependencies**: las de la 001, sin dependencias nuevas.

- **API:** NestJS 12, Drizzle ORM + postgres.js, zod 4, `@nestjs/swagger`.
- **Web:** Next.js 16 (App Router), React 19, Tailwind 4.
- **Compartido:** `@mercado/shared` (esquemas y enums nuevos de `market`, acciones de auditoría y códigos de
  error).

**Storage**: PostgreSQL 17 (Supabase): 5 tablas nuevas del módulo `market` y cambio del `CHECK` de acciones
de `audit_log` ([data-model.md](data-model.md)). Redis no se usa en esta spec (solo lo sigue usando la
sesión de la 001).

**Testing**:

- **Vitest:** unitarias de dominio (FR-006, FR-020, FR-022, política de asociación) con nombres `FR-xxx`/`RB-01`.
- **Vitest + Supertest** contra PostgreSQL y Redis reales en Docker: caminos críticos, matriz 403, RB-01 por
  endpoint, FR-016 y concurrencia (R11).
- **Playwright** (perfil móvil 375 px): solo los dos caminos críticos (modo rápido).

**Target Platform**: API en Render, web en Vercel; navegadores móviles modernos.

**Project Type**: aplicación web (monorepo pnpm: `apps/api`, `apps/web`, `packages/shared`).

**Performance Goals**: plano de 200 puestos en menos de 2 s en celular (SC-008): una consulta con
`sectors ⋈ stalls ⋈ stores` más una consulta por lotes a `DirectorioUsuarios`.

**Constraints**: sin estado en memoria; correcto sin Redis (esta spec no depende de él); Render Free.

**Scale/Scope**: piloto con un mercado, decenas de sectores y hasta ~200 puestos. 14 operaciones REST
([contracts/openapi.yaml](contracts/openapi.yaml)) y 6 pantallas (4 de admin, 2 de comerciante).

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

Comprobado antes de la fase 0 y otra vez después del diseño. No hay violaciones sin justificar.

- [x] **I. SDD:** spec aprobada por el usuario (2026-11-11) con sus ajustes; rama `002-mercado-puestos`. La
      desviación respecto a la ficha (trabajadores de puesto diferidos) está anotada en la spec.
- [x] **II. Monolito modular:**
  - Módulo `market`, previsto en la constitución; `domain/` sin NestJS, Drizzle ni Redis (prueba de imports,
    R11).
  - `market` no lee ni escribe tablas de `auth` ni de `audit`: usa `DirectorioUsuarios`,
    `RegistroRestriccionesRol` y `AuditRecorder`. Dependencias sin ciclos (`market → auth`, `market → audit`).
  - Ver Complexity Tracking: transacción compartida con `auth` y FK hacia `users`.
- [x] **III. Backend como única puerta:** la web solo llama a `/api/v1`; RLS sin políticas en las tablas
      nuevas.
- [x] **IV. PostgreSQL fuente de verdad:** `CHECK` y `UNIQUE` como red de seguridad (código, número por
      sector, activo ⇒ comerciante, una asociación vigente); bloqueo de fila para las invariantes entre
      tablas; migración en `supabase/migrations`. La semilla de mercado es solo local (R13).
- [x] **V. Redis solo acelera:** esta spec no guarda ni lee nada en Redis.
- [x] **VI. Backend sin estado:** sin estado en memoria; el registro de restricciones de rol es
      configuración que se reconstruye al arrancar, no estado de usuario.
- [x] **VII. Contratos de API:** `/api/v1`, contrato en [contracts/openapi.yaml](contracts/openapi.yaml),
      esquemas zod compartidos, errores uniformes con tres códigos nuevos (`NOMBRE_EN_USO`, `CODIGO_EN_USO`,
      `NUMERO_EN_USO`). Ninguna operación de esta spec exige `Idempotency-Key`; los reintentos de alta chocan
      con `UNIQUE` y los demás son sustituciones idempotentes.
- [x] **VIII. Estados explícitos y auditados:** máquina de estados del puesto en `market/domain`
      (`TRANSICION_INVALIDA` si no se permite), historial en `stall_status_log` y auditoría de cada
      transición, incluidas las provocadas por la desasociación.
- [x] **IX. Seguridad por defecto:** rol verificado por `RolesGuard` (403 auditado) y propiedad del recurso en
      la consulta (403 auditado, idéntico para ajeno e inexistente, R4). Sin documentos privados ni secretos
      nuevos.
- [x] **X. Dependencias externas:** ninguna nueva (la imagen se difiere a la 003).
- [x] **XI. Pruebas:** unitarias con id de regla, integración de los endpoints críticos, matriz 403 y RB-01
      por endpoint (`"RB-01 …"`), FR-016 y concurrencia de asociación y apertura. No aplica RB-03/RB-04.
- [x] **XII. Móvil primero:** 6 pantallas diseñadas a 375 px y comprobadas a 360 y 412 px.

## Project Structure

### Documentation (this feature)

```text
specs/002-mercado-puestos/
├── spec.md
├── plan.md              # este archivo
├── research.md          # fase 0
├── data-model.md        # fase 1
├── quickstart.md        # fase 1
├── contracts/
│   └── openapi.yaml     # fase 1
├── checklists/
│   └── requirements.md
└── tasks.md             # /speckit-tasks (no lo crea /speckit-plan)
```

### Source Code (repository root)

```text
packages/shared/src/
├── market/
│   ├── enums.ts              # EstadoPuesto, DiaSemana, MotivoCerrada, reglas de OPERACION_NO_PERMITIDA
│   ├── schemas.ts            # sector, puesto, cambio de estado, asignación, tienda y horario (zod)
│   ├── schemas.spec.ts
│   └── types.ts              # DTOs de respuesta del contrato
├── audit/acciones.ts         # + acciones de research R10
└── errors.ts                 # + NOMBRE_EN_USO, CODIGO_EN_USO, NUMERO_EN_USO

apps/api/src/modules/
├── market/
│   ├── domain/               # estado-puesto.ts, horario.ts, tienda.ts (abiertaEfectiva, permisos de edición),
│   │                         # politica-asociacion.ts, normalizacion.ts (+ *.spec.ts)
│   ├── application/
│   │   ├── ports/            # sectores, puestos, asociaciones y tiendas (repositorios)
│   │   ├── acceso-puestos.service.ts       # RB-01: única vía para que el comerciante obtenga su puesto
│   │   ├── sectores/*.use-case.ts          # crear, listar, editar, eliminar
│   │   ├── puestos/*.use-case.ts           # crear, ver, editar, cambiar estado, plano
│   │   ├── asociacion/*.use-case.ts        # asignar (asociar/reasignar/quitar), historial
│   │   ├── mis-puestos/*.use-case.ts       # listar, ver, editar tienda, abrir/cerrar
│   │   └── restriccion-rol-comerciante.ts  # FR-016, registrada en RegistroRestriccionesRol
│   ├── infrastructure/       # schema.ts (Drizzle) y repositorios drizzle-*.repository.ts
│   ├── presentation/         # sectors.controller.ts, stalls.controller.ts, me-stalls.controller.ts, dto
│   └── market.module.ts
├── auth/
│   ├── application/directorio-usuarios.service.ts        # nuevo, exportado
│   ├── application/registro-restricciones-rol.ts         # nuevo, exportado
│   ├── application/cambiar-rol.use-case.ts               # + ejecuta las restricciones registradas
│   └── auth.module.ts                                    # exports
├── audit/domain/detalles-por-accion.ts                    # + esquemas de detalles nuevos; ACCESO_DENEGADO como unión
└── (app.module.ts: + MarketModule)

apps/api/src/database/
├── schema/index.ts           # + tablas de market
└── errores.ts                # + violaciones de UNIQUE → códigos de research R7
apps/api/src/scripts/seed-mercado-local.ts                # R13

apps/api/test/
├── market-sectores.e2e-spec.ts, market-puestos.e2e-spec.ts, market-asociacion.e2e-spec.ts,
│   market-tienda.e2e-spec.ts                              # caminos críticos H1–H3
├── rb01-aislamiento.e2e-spec.ts                           # SC-001
├── market-concurrencia.e2e-spec.ts                        # FR-015, SC-006, FR-016 simultáneo
├── users-rol-comerciante.e2e-spec.ts                      # FR-016 / SC-010
├── arquitectura.spec.ts                                   # imports de domain/ y uso de AccesoPuestos
├── permisos/matriz.ts                                     # + filas de las rutas nuevas
└── rutas-declaradas.e2e-spec.ts                           # lee todos los specs/*/contracts/openapi.yaml

supabase/migrations/<timestamp>_mercado_puestos.sql        # generada con db:generate (+ RLS a mano)

apps/web/src/
├── app/(admin)/admin/sectores/page.tsx
├── app/(admin)/admin/puestos/page.tsx                     # plano con filtros
├── app/(admin)/admin/puestos/nuevo/page.tsx
├── app/(admin)/admin/puestos/[id]/page.tsx                # datos, estado, asociación, historial
├── app/(comerciante)/layout.tsx                           # guardia de rol COMERCIANTE (como (admin))
├── app/(comerciante)/mi-puesto/page.tsx
├── app/(comerciante)/mi-puesto/[id]/page.tsx              # tienda y horario
├── components/market/                                     # editor de horario, insignia de estado, etc.
├── lib/market/api.ts                                      # llamadas al contrato con el api-client de la 001
└── components/nav-rol.tsx                                 # + enlaces por rol

apps/web/e2e/mercado.spec.ts                               # Playwright: 2 caminos críticos a 375 px
```

**Structure Decision**: monorepo existente. Un módulo nuevo `market` en la API, con cambios pequeños y
exportados en `auth` (directorio y restricciones de rol) y en `audit` (acciones). En la web, rutas nuevas
en el grupo `(admin)` y un grupo nuevo `(comerciante)`.

## Fases de implementación (orientativas para `/speckit-tasks`)

1. **Base compartida y datos:** enums y esquemas en `@mercado/shared`, códigos de error y acciones de
   auditoría; esquema Drizzle, migración (RLS a mano) y semilla local; `rutas-declaradas` y prueba de
   arquitectura.
2. **Dominio:** estado del puesto, horario, tienda (`abiertaEfectiva`, permisos de edición y apertura),
   política de asociación, normalización. Solo unitarias.
3. **Puente con `auth`:** `DirectorioUsuarios`, `RegistroRestriccionesRol` y su uso en `CambiarRolUseCase`
   (FR-016) con su e2e. **Toca permisos de la 001: revisión explícita.**
4. **Admin (H1, H2):** sectores, puestos, plano, cambio de estado, asociación e historial; e2e de caminos
   críticos, matriz 403 y concurrencia de asociación.
5. **Comerciante y RB-01 (H3, H4):** `AccesoPuestos`, mis puestos, tienda y apertura; `rb01-aislamiento` y
   concurrencia de apertura contra suspensión y desasociación. **Permisos: revisión explícita.**
6. **Web:** pantallas de admin y de comerciante a 375 px; Playwright de los dos caminos críticos.
7. **Despliegue y evidencia:** migración en Supabase, recorrido del [quickstart](quickstart.md) en producción
   y `docs/evidencias/002.md`. Actualizar el contrato de la 001 (`PUT /users/{id}/role`, 409
   `COMERCIANTE_CON_PUESTOS`).

Al final de cada fase: parada y revisión con el usuario (CLAUDE.md).

## Riesgos y seguimiento

| Riesgo                                                                                                  | Mitigación                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| La invariante "tienda abierta ⇒ puesto ACTIVO con comerciante" no tiene `CHECK` en la BD (cruza tablas) | Todas las escrituras pasan por el módulo y bloquean la fila del puesto; prueba de concurrencia repetida (SC-006). Si aparece otro camino de escritura, añadir un trigger de restricción |
| Un caso de uso del comerciante que lea el puesto sin filtrar por comerciante rompería RB-01             | Única vía `AccesoPuestos` + prueba de arquitectura + `rb01-aislamiento` sobre todas las rutas de `/me/stalls`                                                                           |
| Interbloqueos entre asociación, cambio de rol y suspensión                                              | Orden fijo de bloqueos usuario → puesto (R5); el cambio de rol no bloquea puestos                                                                                                       |
| La 005 necesitará filtrar tiendas "abiertas" con el estado de la cuenta, que es de `auth`               | Decisión diferida a la 005 (R6); no se desnormaliza ahora                                                                                                                               |
| `ACCESO_DENEGADO` cambia de forma de detalles (unión) y podría romper las pruebas de la 001             | La variante por rol no cambia; las pruebas de auditoría de la 001 se ejecutan sin tocarlas                                                                                              |

## Complexity Tracking

| Tensión con la constitución                                                                                                                                           | Por qué es necesaria                                                                                                                        | Alternativa más simple descartada porque                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **II** — `market` comparte su transacción con `auth` (`DirectorioUsuarios.bloquearParaAsociar(tx)`) y `auth` ejecuta dentro de la suya una regla de `market` (FR-016) | Sin el bloqueo común de la fila del usuario, una asociación y un cambio de rol simultáneos podrían dejar un repartidor asociado a un puesto | Eventos asíncronos no pueden rechazar en la misma transacción; leer `users` desde `market` está prohibido |
| **II** — FK de `stalls.merchant_id`, `stall_assignments.*` y `stores.updated_by` hacia `users(id)`                                                                    | Red de seguridad del principio IV: un puesto no puede apuntar a un usuario inexistente                                                      | Sin FK, la integridad dependería solo del código; `market` sigue sin leer ni escribir `users`             |
| **IX** — un puesto inexistente responde 403 (no 404) al comerciante                                                                                                   | La spec (FR-026) exige no revelar qué puestos existen                                                                                       | Responder 404 distinguiría "no existe" de "es ajeno"                                                      |
