---
description: 'Lista de tareas de 002-mercado-puestos'
---

# Tasks: Mercado, puestos, comerciantes y tiendas virtuales

**Input**: documentos de diseño en `specs/002-mercado-puestos/` ([spec.md](spec.md), [plan.md](plan.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/openapi.yaml](contracts/openapi.yaml),
[quickstart.md](quickstart.md)).

**Tests**: obligatorias (constitución, principio XI), en **modo rápido**: unitarias de todas las reglas de
dominio, integración de los caminos críticos, matriz 403, RB-01 en cada endpoint del comerciante, FR-016 y
concurrencia; Playwright solo para los dos caminos críticos. En cada fase las pruebas se escriben **antes**
que el código que prueban y deben fallar primero. Cada prueba lleva en el nombre el requisito que verifica
(`"FR-006 ..."`, `"RB-01 ..."`, `"SC-006 ..."`).

**Organización**: configuración → base común → una fase por historia (todas P1, en el orden de la spec) →
web → cierre. Las historias se verifican por API en su fase; las pantallas se construyen y validan a 375 px
(y 360/412) en la fase web, como en la 001.

**Revisión**: al terminar cada fase, parar, resumir y esperar la revisión del usuario (CLAUDE.md). Las fases
4 (FR-016 en el cambio de rol de la 001) y 5–6 (RB-01) tocan permisos: revisión explícita.

## Formato: `[ID] [P?] [Historia] Descripción`

- **[P]**: se puede hacer en paralelo (archivos distintos, sin dependencias pendientes).
- **[USn]**: historia de la spec (US1 = Historia 1, …, US4 = Historia 4).

## Convenciones de rutas

- API: `apps/api/src/modules/market/{domain,application,infrastructure,presentation}/`.
- Pruebas unitarias junto al código (`*.spec.ts`, `pnpm test`); integración en `apps/api/test/*.e2e-spec.ts`
  (`pnpm test:infra:up` y `pnpm test:e2e`, contra PostgreSQL y Redis reales).
- Compartido: `packages/shared/src/market/`. Web: `apps/web/src/`. Playwright: `apps/web/e2e/`.
- Patrones de la 001 que se reutilizan sin copiarlos: `Transacciones` (`apps/api/src/database/transaction.ts`),
  `AUDIT_RECORDER` con `tx`, `ErrorDominio` (`apps/api/src/common/domain/error-dominio.ts`), `@Roles(...)` +
  `RolesGuard`, `ZodValidationPipe`, `Contexto`/`UsuarioActual`, `ESQUEMA_ERROR` de `common/http/openapi.ts`.

---

## Phase 1: Configuración y contratos compartidos

**Propósito**: tipos, esquemas, códigos de error y acciones de auditoría que usan todas las historias, y
pruebas transversales que las demás fases deben mantener en verde.

- [x] T001 [P] Crear `packages/shared/src/market/enums.ts` con `EstadoPuesto` (`ACTIVO`, `INACTIVO`, `SUSPENDIDO`), `DiaSemana` (`LUNES` … `DOMINGO`, en ese orden), `MotivoCerrada` (data-model, "Valores derivados") y `ReglaMercado` (las nueve reglas de `OPERACION_NO_PERMITIDA` de research R7), con sus arrays `as const` como en `packages/shared/src/auth/enums.ts`
- [x] T002 [P] Escribir `packages/shared/src/market/schemas.spec.ts` (debe fallar): nombre de sector 2–50 recortado; código 2–12 `[A-Za-z0-9-]` normalizado a mayúsculas; número 1–10 normalizado a mayúsculas; `PuestoPatch` rechaza `code` y el objeto vacío; `CambioEstadoRequest` con motivo 5–500 opcional; `AsignacionRequest` con `merchantId` UUID o `null`; horario de exactamente 7 días en orden LUNES…DOMINGO, `HH:MM` válido y `opensAt < closesAt` con el mensaje que nombra el día (FR-020); `TiendaRequest` nombre 2–60 y descripción ≤ 500; `{ isOpen: boolean }`. Mensajes en español (FR-031)
- [x] T003 Implementar `packages/shared/src/market/schemas.ts` con zod (reutilizar `objeto` y los helpers de `packages/shared/src/validacion.ts`) hasta que pase T002
- [x] T004 [P] Crear `packages/shared/src/market/types.ts` con los DTOs de respuesta del contrato (`Sector`, `SectorConPuestos`, `PuestoResumen`, `PuestoPlano`, `PuestoDetalle`, `PuestoPropio`, `Tienda`, `DiaHorario`, `Asociacion`, `Comerciante`) y exportar todo `market/` desde `packages/shared/src/index.ts`
- [x] T005 [P] Añadir `NOMBRE_EN_USO`, `CODIGO_EN_USO` y `NUMERO_EN_USO` (409) a `CodigoError` y `ESTADO_HTTP_POR_CODIGO` en `packages/shared/src/errors.ts`
- [x] T006 [P] Añadir a `AccionAuditoria` en `packages/shared/src/audit/acciones.ts` las acciones de research R10: `SECTOR_CREADO`, `SECTOR_EDITADO`, `SECTOR_ELIMINADO`, `PUESTO_CREADO`, `PUESTO_EDITADO`, `PUESTO_ESTADO_CAMBIADO`, `COMERCIANTE_ASOCIADO`, `COMERCIANTE_REASIGNADO`, `COMERCIANTE_DESASOCIADO`, `TIENDA_EDITADA`, `TIENDA_ABIERTA`, `TIENDA_CERRADA`
- [x] T007 Ampliar `apps/api/src/modules/audit/domain/detalles-por-accion.spec.ts` (debe fallar): un caso válido y uno con clave extra por cada acción nueva, y `ACCESO_DENEGADO` aceptando tanto la variante por rol de la 001 como `{ metodo, ruta, causa: 'PUESTO_AJENO' }` y rechazando una mezcla de ambas
- [x] T008 Implementar los esquemas estrictos de detalles de las acciones nuevas y la unión de `ACCESO_DENEGADO` en `apps/api/src/modules/audit/domain/detalles-por-accion.ts` (tabla de research R10) hasta que pase T007, sin cambiar los de la 001
- [x] T009 [P] Cambiar `apps/api/test/rutas-declaradas.e2e-spec.ts` para que lea la unión de todos los `specs/*/contracts/openapi.yaml` (cada contrato con `servers: /api/v1`); debe seguir pasando con la 001 y fallar hasta que existan las rutas de la 002. Hasta el final de la fase 6, los e2e de cada checkpoint se ejecutan excluyendo este archivo (`pnpm test:e2e --exclude test/rutas-declaradas.e2e-spec.ts`); se vuelve a incluir en T060
- [x] T010 [P] Crear `apps/api/test/arquitectura.spec.ts` ("Principio II ..."): ningún archivo bajo `apps/api/src/modules/*/domain/` importa `@nestjs/*`, `drizzle-orm`, `postgres`, `ioredis` ni `bullmq`, ni rutas de `infrastructure/` o `presentation/` (lectura estática de imports; debe pasar ya con la 001)

**Checkpoint**: `pnpm --filter @mercado/shared test` y `pnpm test` en verde; `rutas-declaradas` falla solo por las rutas de la 002.

---

## Phase 2: Base común (bloquea todas las historias)

**Propósito**: esquema y migración, puente con `auth` (directorio de usuarios), esqueleto del módulo y ayudas
de prueba.

**⚠️ CRITICAL**: ninguna historia puede empezar hasta terminar esta fase.

### 2.1 Esquema y migración

- [x] T011 Crear `apps/api/src/modules/market/infrastructure/schema.ts` con Drizzle: `sectors`, `stalls`, `stall_status_log`, `stall_assignments` y `stores` con todas las columnas, FK, `CHECK`, índices únicos (`lower(name)`, `code`, `(sector_id, number)`, parcial `stall_assignments(stall_id) WHERE ended_at IS NULL`) e índices de data-model.md, nombres de restricción explícitos y `.enableRLS()` en todas; exportarlas desde `apps/api/src/database/schema/index.ts`
- [x] T012 Generar la migración con `pnpm --filter api db:generate` en `supabase/migrations/<timestamp>_mercado_puestos.sql`; revisar que incluye el `CHECK audit_log_action_valida` actualizado (T006) y RLS en las cinco tablas (añadir a mano lo que Drizzle no genere, como en la migración de la 001); aplicarla en local con `pnpm --filter api db:migrate-local`
- [x] T013 [P] Escribir `apps/api/test/market-esquema.e2e-spec.ts` ("Principio IV ..."): RLS activado en las cinco tablas; la BD rechaza un puesto ACTIVO sin `merchant_id`, un código en minúsculas, dos asociaciones vigentes del mismo puesto, dos sectores "Carnes"/"carnes", un horario de 6 días y borrar un sector con puestos
- [x] T014 Mapear en `apps/api/src/database/errores.ts` las violaciones de `UNIQUE` por nombre de restricción a `NOMBRE_EN_USO`, `CODIGO_EN_USO` y `NUMERO_EN_USO` (research R7), igual que `EMAIL_EN_USO`

### 2.2 Puente con `auth` (research R2)

- [x] T015 Escribir `apps/api/src/modules/auth/application/directorio-usuarios.spec.ts` (debe fallar): `bloquearParaAsociar(id, tx)` devuelve `{ id, rol, estado }` o `null` y usa el bloqueo de fila del repositorio; `resumenes(ids)` devuelve `{ id, nombre, email, estado }` en una sola llamada al repositorio y un mapa vacío con `ids` vacío
- [x] T016 Implementar `apps/api/src/modules/auth/application/directorio-usuarios.service.ts` sobre `USUARIOS_REPOSITORY` (reutilizar `buscarPorIdParaActualizar`; añadir `buscarResumenes(ids)` al puerto `apps/api/src/modules/auth/application/ports/usuarios.repository.ts` y a `apps/api/src/modules/auth/infrastructure/drizzle-usuarios.repository.ts`) y exportarlo en `apps/api/src/modules/auth/auth.module.ts`

### 2.3 Módulo `market` y ayudas

- [x] T017 [P] Definir los puertos de repositorio en `apps/api/src/modules/market/application/ports/` (`sectores.repository.ts`, `puestos.repository.ts`, `asociaciones.repository.ts`, `tiendas.repository.ts`, `historial-estado-puesto.repository.ts`) con símbolos de inyección y métodos que reciben `Ejecutor`/`DbTx`, incluido `puestos.bloquearParaActualizar(id, tx)` (`FOR UPDATE`, research R5)
- [x] T018 [P] Escribir `apps/api/src/modules/market/domain/normalizacion.spec.ts` y luego `normalizacion.ts`: recorte, mayúsculas de código y número, nombre de tienda inicial `Puesto <código>` y horario inicial de 7 días cerrados (FR-018, R9)
- [x] T019 Crear `apps/api/src/modules/market/market.module.ts` (importa `AuthModule` y `AuditModule`; sin controladores aún) y registrarlo en `apps/api/src/app.module.ts`
- [x] T020 [P] Añadir a `apps/api/test/setup/fixtures.ts` (o un `apps/api/test/setup/mercado.ts` nuevo) ayudas para crear sectores, puestos, comerciantes con sesión (reutilizando las de usuarios de la 001) y asociaciones por API, y para leer la auditoría por acción y entidad; añadir las cinco tablas de `market` a `TABLAS` de `apps/api/test/setup/test-app.ts` para que `limpiar()` las vacíe (antes que `users`, por las FK)

**Checkpoint**: migración aplicada, `market-esquema` en verde, app arranca con `MarketModule`.

---

## Phase 3: Historia 1 — El admin organiza el mercado en sectores y puestos (P1) 🎯 MVP

**Goal**: sectores, puestos con código y número únicos, estado con su máquina de estados y plano digital.

**Independent Test**: con una cuenta admin, crear dos sectores y tres puestos, abrir el plano y comprobar la
agrupación por sector, el orden por número y el estado (spec, H1).

### Pruebas (antes del código)

- [x] T021 [P] [US1] Escribir `apps/api/src/modules/market/domain/estado-puesto.spec.ts` ("FR-006 ..."): las 9 combinaciones de la tabla de research R8 (permitida, motivo obligatorio u opcional, `cerrarTienda`), mismo estado → `TRANSICION_INVALIDA`, → ACTIVO sin comerciante → `PUESTO_SIN_COMERCIANTE`
- [x] T022 [P] [US1] Escribir `apps/api/src/modules/market/domain/tienda.spec.ts` ("FR-022 ..."): `abiertaEfectiva` solo con `isOpen` ∧ puesto ACTIVO ∧ cuenta ACTIVA, y `motivoCerrada` para cada caso de data-model (incluidos `COMERCIANTE_SUSPENDIDO`, `COMERCIANTE_PENDIENTE` y `SIN_COMERCIANTE`)
- [x] T023 [P] [US1] Escribir `apps/api/test/market-sectores.e2e-spec.ts` (H1 escenarios 1, 2 y 8): alta, nombre repetido sin distinguir mayúsculas ni espacios → 409 `NOMBRE_EN_USO`, renombrar, listar con `stallCount`, eliminar vacío → 204, eliminar con puestos → 409 `SECTOR_CON_PUESTOS`, 404 de sector inexistente, y auditoría `SECTOR_*` con sus detalles (FR-029)
- [x] T024 [P] [US1] Escribir `apps/api/test/market-puestos.e2e-spec.ts` (H1 escenarios 3–7): alta INACTIVO sin comerciante con tienda "Puesto C-01" cerrada y 7 días cerrados; `c-01` repetido → `CODIGO_EN_USO`; mismo número en el mismo sector → `NUMERO_EN_USO` y en otro sector permitido (también al mover); `PATCH` con `code` → 400; plano agrupado (sectores por nombre, puestos por número) con filtros `sectorId` y `status` y "sin comerciante"; → ACTIVO sin comerciante → 409; → SUSPENDIDO sin motivo → 409 y con motivo → 200; `stall_status_log` y `PUESTO_ESTADO_CAMBIADO` con anterior, nuevo y motivo; `GET /stalls/{id}` inexistente → 404; y "FR-030 ...": si la auditoría falla dentro de la transacción, el cambio de estado del puesto se revierte (estado, `stall_status_log` y tienda sin cambios), con el patrón de `apps/api/test/auditoria.e2e-spec.ts` de la 001 (`ajustar` + `overrideProvider(AUDIT_RECORDER)` que lanza solo para `PUESTO_ESTADO_CAMBIADO`)
- [x] T025 [US1] Ampliar la matriz de permisos para recursos que no son usuarios: añadir a `FilaMatriz` en `apps/api/test/permisos/matriz.ts` un campo `objetivo?: 'usuario' | 'sector' | 'puesto' | 'puestoPropio'` (por defecto `usuario`, sin cambiar las filas de la 001) y hacer que `apps/api/test/permisos.e2e-spec.ts` sustituya `{id}` por el id del recurso correspondiente, creado en el `beforeAll` (`puestoPropio` = puesto asociado al comerciante que hace la petición). Después, añadir a la matriz las filas de `/sectors`, `/sectors/{id}`, `/stalls`, `/stalls/{id}` y `/stalls/{id}/status` (solo `ADMIN`) con cuerpos válidos (SC-002)

### Implementación

- [x] T026 [US1] Implementar `apps/api/src/modules/market/domain/estado-puesto.ts` (función pura `validarTransicion`) hasta que pase T021
- [x] T027 [US1] Implementar `apps/api/src/modules/market/domain/tienda.ts` (`abiertaEfectiva`, `motivoCerrada`) hasta que pase T022
- [x] T028 [P] [US1] Implementar `apps/api/src/modules/market/infrastructure/drizzle-sectores.repository.ts` (alta, lista con conteo de puestos, edición, borrado, `tienePuestos`)
- [x] T029 [P] [US1] Implementar `apps/api/src/modules/market/infrastructure/drizzle-puestos.repository.ts` (alta, búsqueda, `bloquearParaActualizar` con `FOR UPDATE`, mover sector/número, cambio de estado, consulta del plano `sectors ⋈ stalls ⋈ stores` ordenada y filtrada, sin método para cambiar el código), `drizzle-tiendas.repository.ts` (alta inicial y `cerrar`) y `drizzle-historial-estado-puesto.repository.ts`
- [x] T030 [US1] Implementar los casos de uso de sectores en `apps/api/src/modules/market/application/sectores/` (`crear`, `listar`, `editar`, `eliminar`), cada escritura en transacción con su auditoría con `tx` (FR-030); editar sin cambios no audita
- [x] T031 [US1] Implementar en `apps/api/src/modules/market/application/puestos/` `crear-puesto.use-case.ts` (puesto + tienda inicial + `PUESTO_CREADO` en una transacción, FR-018), `ver-puesto.use-case.ts` (404 `NO_ENCONTRADO`) y `editar-puesto.use-case.ts` (FR-004, `PUESTO_EDITADO` solo con cambios)
- [x] T032 [US1] Implementar `apps/api/src/modules/market/application/puestos/cambiar-estado.use-case.ts`: bloquear el puesto, `validarTransicion`, actualizar estado, `stall_status_log`, cerrar la tienda si corresponde y auditar `PUESTO_ESTADO_CAMBIADO` y `TIENDA_CERRADA` (`causa: PUESTO_INACTIVO|PUESTO_SUSPENDIDO`), todo en una transacción (FR-007)
- [x] T033 [US1] Implementar `apps/api/src/modules/market/application/puestos/ver-plano.use-case.ts`: consulta del plano + `DirectorioUsuarios.resumenes` de los comerciantes de la página + `abiertaEfectiva`/`motivoCerrada` (FR-009, R6)
- [x] T034 [US1] Crear `apps/api/src/modules/market/presentation/sectors.controller.ts` y `stalls.controller.ts` (`GET/POST /stalls`, `GET/PATCH /stalls/{id}`, `PUT /stalls/{id}/status`) con `@Roles('ADMIN')`, `ZodValidationPipe`, decoradores de Swagger y mapeo a los DTOs del contrato en `apps/api/src/modules/market/presentation/dto.ts`; registrar controladores y proveedores en `market.module.ts` hasta que pasen T023–T025

**Checkpoint**: H1 completa por API; parada y revisión.

---

## Phase 4: Historia 2 — El admin asocia un comerciante a sus puestos (P1)

**Goal**: asociar, reasignar y quitar el comerciante de un puesto con historial; FR-016 en el cambio de rol de
la 001.

**Independent Test**: crear un comerciante (001), asociarlo a dos puestos y comprobar que al iniciar sesión
ve exactamente esos dos (con `GET /me/stalls` de la fase 5, o por el plano del admin mientras tanto).

**⚠️ Revisión explícita**: modifica `CambiarRolUseCase` de la 001 (permisos).

### Pruebas (antes del código)

- [x] T035 [P] [US2] Escribir `apps/api/src/modules/market/domain/politica-asociacion.spec.ts` ("FR-012 ...", "FR-014 ..."): asociar exige rol `COMERCIANTE` y cuenta `ACTIVA` o `PENDIENTE_ACTIVACION`; mismo comerciante → `MISMO_COMERCIANTE`; puesto ya con comerciante al asociar → `PUESTO_CON_COMERCIANTE`; reasignar y quitar exigen motivo; quitar sin comerciante → `PUESTO_SIN_COMERCIANTE`; quitar en un puesto ACTIVO devuelve los efectos "pasar a INACTIVO" y "cerrar tienda"; reasignar devuelve "cerrar tienda" sin cambio de estado
- [x] T036 [P] [US2] Escribir `apps/api/test/market-asociacion.e2e-spec.ts` (H2 escenarios 1–4 y 6): asociar comerciante activo y pendiente; rechazar cliente, repartidor, admin y suspendido; reasignar con motivo (el plano muestra al nuevo comerciante; con la tienda abierta, queda cerrada en la misma operación con `COMERCIANTE_REASIGNADO` y `TIENDA_CERRADA` (`causa: REASIGNACION`) y el puesto conserva su estado; si el cierre falla, no se reasigna); quitar en un puesto ACTIVO → INACTIVO + tienda cerrada con `COMERCIANTE_DESASOCIADO`, `PUESTO_ESTADO_CAMBIADO` (`causa: DESASOCIACION`) y `TIENDA_CERRADA` en la auditoría; si la escritura de la tienda falla (forzado en la prueba), no se aplica nada (FR-014); `GET /stalls/{id}/assignments` con el historial completo (FR-017); `merchantId` inexistente → 404
- [x] T037 [P] [US2] Escribir `apps/api/test/users-rol-comerciante.e2e-spec.ts` ("FR-016 ...", SC-010): `PUT /users/{id}/role` de un comerciante con puestos → 409 `OPERACION_NO_PERMITIDA` con `regla: COMERCIANTE_CON_PUESTOS`, sin cambios en el rol, sin sesiones cerradas; tras quitarle los puestos, el cambio funciona
- [x] T038 [P] [US2] Escribir en `apps/api/test/market-concurrencia.e2e-spec.ts` ("FR-015 ...", "FR-016 ..."): dos asociaciones simultáneas de comerciantes distintos al mismo puesto → una 200 y otra 409 `PUESTO_CON_COMERCIANTE`, una sola asociación vigente; cambio de rol simultáneo a una asociación del mismo comerciante → nunca acaba un no-comerciante asociado (repetir 20 veces)
- [x] T039 [P] [US2] Escribir `apps/api/src/modules/auth/application/registro-restricciones-rol.spec.ts` y ampliar `apps/api/src/modules/auth/application/cambiar-rol.spec.ts`: las restricciones registradas se ejecutan en la transacción, después de bloquear la fila y antes de cambiar el rol; la primera que falle rechaza con `OPERACION_NO_PERMITIDA` y su regla; sin restricciones, el comportamiento de la 001 no cambia
- [x] T040 [US2] Añadir a `apps/api/test/permisos/matriz.ts` las filas de `PUT /stalls/{id}/merchant` y `GET /stalls/{id}/assignments` (solo `ADMIN`)

### Implementación

- [x] T041 [US2] Implementar `apps/api/src/modules/market/domain/politica-asociacion.ts` hasta que pase T035
- [x] T042 [US2] Implementar `apps/api/src/modules/auth/application/registro-restricciones-rol.ts` (servicio exportado con `registrar(fn)` y `comprobar(usuarioId, rolNuevo, tx)`) y llamarlo en `apps/api/src/modules/auth/application/cambiar-rol.use-case.ts`; exportarlo en `auth.module.ts` hasta que pase T039
- [x] T043 [US2] Implementar `apps/api/src/modules/market/infrastructure/drizzle-asociaciones.repository.ts` (abrir, cerrar, vigente por puesto, `contarVigentesDeComerciante`, historial más reciente primero)
- [x] T044 [US2] Implementar `apps/api/src/modules/market/application/restriccion-rol-comerciante.ts` (FR-016: rechaza si el usuario tiene asociaciones vigentes) y registrarla en `onModuleInit` de `market.module.ts`
- [x] T045 [US2] Implementar `apps/api/src/modules/market/application/asociacion/asignar-comerciante.use-case.ts`: en una transacción, `DirectorioUsuarios.bloquearParaAsociar` (si hay `merchantId`) → `bloquearParaActualizar` del puesto (orden de research R5) → política → actualizar `stalls.merchant_id` y `stall_assignments` → si se quita en ACTIVO, transición a INACTIVO con `stall_status_log` y cierre de la tienda; si se reasigna, cierre de la tienda → auditoría `COMERCIANTE_*`, `PUESTO_ESTADO_CAMBIADO` y `TIENDA_CERRADA` con `tx`
- [x] T046 [US2] Implementar `apps/api/src/modules/market/application/asociacion/historial-asociaciones.use-case.ts` (con `resumenes` de los comerciantes) y añadir `PUT /stalls/{id}/merchant` y `GET /stalls/{id}/assignments` a `stalls.controller.ts` hasta que pasen T036–T038 y T040
- [x] T047 [US2] Documentar en `specs/001-auth-usuarios/contracts/openapi.yaml` el 409 `OPERACION_NO_PERMITIDA` con `regla: COMERCIANTE_CON_PUESTOS` de `PUT /users/{id}/role` (FR-016) y la condición en `apps/api/src/modules/auth/presentation/users.controller.ts` (`@ApiResponse`)

**Checkpoint**: H2 completa por API y FR-016 en verde; parada y revisión explícita.

---

## Phase 5: Historia 3 — El comerciante gestiona "Mi puesto / Mi tienda" (P1)

**Goal**: el comerciante lista sus puestos, edita su tienda y la abre o cierra según el estado del puesto.

**Independent Test**: con un comerciante asociado a un puesto ACTIVO, editar nombre, descripción y horario,
abrir la tienda y comprobar que se guarda (spec, H3).

**⚠️ Revisión explícita**: introduce la comprobación de propiedad (RB-01).

### Pruebas (antes del código)

- [x] T048 [P] [US3] Escribir `apps/api/src/modules/market/domain/horario.spec.ts` ("FR-020 ...") y ampliar `tienda.spec.ts` ("FR-021 ..."): `puedeEditar` es falso solo con el puesto SUSPENDIDO; `puedeAbrir` solo con el puesto ACTIVO; abrir con INACTIVO → `PUESTO_NO_ACTIVO`, con SUSPENDIDO → `PUESTO_SUSPENDIDO`; diferencia de campos para `TIENDA_EDITADA` (solo los que cambian; horario completo antes/después)
- [x] T049 [P] [US3] Escribir `apps/api/test/market-tienda.e2e-spec.ts` (H3 escenarios 1–7): `GET /me/stalls` con dos puestos y vacío; editar nombre/descripción/horario válido con `TIENDA_EDITADA` (solo campos cambiados); horario invertido → 400 que nombra el día; abrir y cerrar en ACTIVO con `TIENDA_ABIERTA`/`TIENDA_CERRADA` (`causa: COMERCIANTE`); pedir el estado que ya tiene → 200 sin auditoría; INACTIVO: editar sí, abrir → 409 `PUESTO_NO_ACTIVO`; SUSPENDIDO: `GET` con `canEditStore: false`, editar y abrir → 409 `PUESTO_SUSPENDIDO`; comerciante suspendido (001) → `isOpenEffective: false` con `COMERCIANTE_SUSPENDIDO` en el plano, y al reactivarlo vuelve a `true` sin escrituras en `stores` (FR-022); con la tienda abierta, el admin pasa el puesto a INACTIVO y otro puesto abierto a SUSPENDIDO → ambas tiendas quedan cerradas en la misma operación, con `PUESTO_ESTADO_CAMBIADO` y `TIENDA_CERRADA` (`causa: PUESTO_INACTIVO` / `PUESTO_SUSPENDIDO`) en la auditoría ("FR-007 ...", H1 escenario 7); y si el cierre de la tienda falla (app de prueba con el repositorio de tiendas sustituido por uno cuyo `cerrar` lanza, con la opción `ajustar` de `crearAppPrueba` en `apps/api/test/setup/test-app.ts`), ni el estado del puesto ni la tienda cambian y no queda auditoría del cambio

### Implementación

- [x] T050 [US3] Implementar `apps/api/src/modules/market/domain/horario.ts` y las funciones `puedeEditar`, `puedeAbrir` y `diferenciaTienda` en `tienda.ts` hasta que pase T048
- [x] T051 [US3] Implementar `apps/api/src/modules/market/application/acceso-puestos.service.ts`: `exigirPropio(puestoId, comercianteId, { ejecutor, paraActualizar })` busca el puesto con `WHERE id = :puesto AND merchant_id = :usuario` (con `FOR UPDATE` si `paraActualizar`) y, si no hay fila, lanza `ErrorDominio('ACCESO_DENEGADO')`; añadir `buscarPropio` a `puestos.repository.ts` y su implementación Drizzle
- [x] T052 [US3] Ampliar `drizzle-tiendas.repository.ts` con `sustituir(datos, tx)` (un único `UPDATE`, FR-023) y `marcarAbierta(isOpen, tx)`, y `drizzle-puestos.repository.ts` con `listarDeComerciante`
- [x] T053 [US3] Implementar en `apps/api/src/modules/market/application/mis-puestos/` `listar-mis-puestos`, `ver-mi-puesto` (con `canEditStore`/`canOpenStore`), `ver-mi-tienda`, `editar-mi-tienda` y `abrir-cerrar-mi-tienda`, todos a través de `AccesoPuestos` (las escrituras con `paraActualizar` dentro de la transacción y auditoría con `tx`)
- [x] T054 [US3] Crear `apps/api/src/modules/market/presentation/me-stalls.controller.ts` (`GET /me/stalls`, `GET /me/stalls/{id}`, `GET/PUT /me/stalls/{id}/store`, `PUT /me/stalls/{id}/store/open`) con `@Roles('COMERCIANTE')` y Swagger; registrarlo en `market.module.ts` hasta que pasen T049 y `rutas-declaradas`

**Checkpoint**: H3 completa por API; parada y revisión explícita.

---

## Phase 6: Historia 4 — Aislamiento entre comerciantes (RB-01) (P1)

**Goal**: ningún comerciante ve ni toca puestos ajenos; respuesta 403 idéntica para ajeno e inexistente y
auditada.

**Independent Test**: con los comerciantes A y B, invocar desde A cada acción de comerciante sobre el puesto
de B y comprobar el 403, la ausencia de cambios y la auditoría (spec, H4).

**⚠️ Revisión explícita**: permisos (RB-01).

### Pruebas (antes del código)

- [x] T055 [P] [US4] Escribir `apps/api/test/rb01-aislamiento.e2e-spec.ts` ("RB-01 ...", SC-001): para cada una de las 4 operaciones con id de `/me/stalls/{id}…` y cada caso (puesto de B, UUID inexistente, puesto recién quitado a A): 403 `ACCESO_DENEGADO` con cuerpo idéntico entre casos y sin `details`; ningún dato de B en la respuesta; puesto y tienda de B sin cambios; un registro `ACCESO_DENEGADO` con actor A, `entidadTipo: PUESTO`, el id pedido y `causa: PUESTO_AJENO`; `GET /me/stalls` de A no incluye el puesto de B; id no UUID → el mismo 403 (spec, aclaración de la fase 6); el admin ve el puesto y la tienda de B con `GET /stalls/{id}` (escenario 6)
- [x] T056 [P] [US4] Añadir a `apps/api/test/permisos/matriz.ts` las filas de `/me/stalls`, `/me/stalls/{id}`, `/me/stalls/{id}/store` (GET y PUT) y `/me/stalls/{id}/store/open` (solo `COMERCIANTE`, con `objetivo: 'puestoPropio'` de T025, para que el rol permitido no reciba el 403 de RB-01), comprobando además que un comerciante recibe 403 en todas las filas `ADMIN` de las fases 3 y 4 (H4 escenario 5)
- [x] T057 [P] [US4] Ampliar `apps/api/test/market-concurrencia.e2e-spec.ts` ("SC-006 ...", repetir 20 veces cada caso): apertura de la tienda simultánea a pasar el puesto a SUSPENDIDO, a INACTIVO y a quitar el comerciante → en el estado final nunca hay `is_open = true` con el puesto no ACTIVO o sin comerciante; edición de la tienda simultánea a una reasignación → la edición queda aplicada antes o responde 403, nunca después
- [x] T058 [P] [US4] Ampliar `apps/api/test/arquitectura.spec.ts` ("RB-01 ..."): ningún archivo de `apps/api/src/modules/market/application/mis-puestos/` llama a métodos de búsqueda de `puestos.repository` que no sean los de `AccesoPuestos`

### Implementación

- [x] T059 [US4] Auditar el rechazo en `AccesoPuestos` (fuera de la transacción, como `AccesoDenegadoFilter`): `ACCESO_DENEGADO` con `entidadTipo: 'PUESTO'`, `entidadId` = id pedido y `detalles: { metodo, ruta, causa: 'PUESTO_AJENO' }` (método y ruta desde el `ContextoPeticion`, ampliándolo si no los lleva); un fallo al auditar se registra en el log y la respuesta sigue siendo el 403
- [x] T060 [US4] Asegurar en `apps/api/src/common/http/http-exception.filter.ts` (o donde se mapee `ErrorDominio`) que el 403 de `AccesoPuestos` usa el mismo `message` que el de `RolesGuard` y nunca lleva `details`, hasta que pasen T055–T058; desde aquí `rutas-declaradas.e2e-spec.ts` vuelve a ejecutarse y debe pasar

- [x] T060a [US4] Auditoría de ids no UUID (spec, aclaración FR-026): en `AccesoPuestos`, `entidadId: 'ID_NO_VALIDO'` e `idPedido` recortado a 64 caracteres si el id no es UUID; `ruta` recortada a 256 aquí y en `AccesoDenegadoFilter` de la 001 (`common/domain/texto-auditado.ts`, que además cambia los caracteres de control por "?"); límites también en el esquema de `ACCESO_DENEGADO`; pruebas en `rb01-aislamiento.e2e-spec.ts` (id no UUID, de 5.000 caracteres, `%20` y `%00`: exactamente un registro en cada caso) y `permisos.e2e-spec.ts` (ruta de 5.000 caracteres)

**Checkpoint**: RB-01 completo; `pnpm test:e2e` en verde; parada y revisión explícita.

---

## Phase 7: Web — pantallas móviles (375 px)

**Propósito**: las 6 pantallas de FR-032 y FR-033, usables a 360–412 px (FR-034, SC-009).

- [x] T061 Leer `apps/web/AGENTS.md` y las guías de `node_modules/next/dist/docs/` sobre App Router, layouts por grupo y `proxy.ts` antes de tocar `apps/web` (CLAUDE.md)
- [x] T062 [P] Crear `apps/web/src/lib/market/api.ts`: funciones tipadas con los DTOs de `@mercado/shared` para todas las operaciones del contrato, sobre el `api-client` de `apps/web/src/lib/auth/api-client.ts` y los mensajes de `apps/web/src/lib/errores.ts` (añadir los códigos y reglas nuevos en español)
- [x] T063 [P] Crear componentes en `apps/web/src/components/market/`: `insignia-estado.tsx` (estado del puesto y abierta/cerrada con su motivo), `editor-horario.tsx` (7 días, cerrado o tramo, error por día) y `formulario-motivo.tsx` (5–500 caracteres), con los componentes de `apps/web/src/components/ui/ui.tsx` y `form/`
- [x] T064 Crear (H1) `apps/web/src/app/(admin)/admin/sectores/page.tsx` (lista, alta, renombrar, eliminar con el error de sector con puestos)
- [x] T065 Crear (H1) `apps/web/src/app/(admin)/admin/puestos/page.tsx` (plano agrupado por sector con filtros de sector y estado) y `apps/web/src/app/(admin)/admin/puestos/nuevo/page.tsx`
- [x] T066 Crear (H2) `apps/web/src/app/(admin)/admin/puestos/[id]/page.tsx`: datos y edición de sector/número, cambio de estado con motivo, asociación (buscar comerciante con `GET /users?role=COMERCIANTE&q=`, o crear uno con `POST /users` y asociarlo; si la asociación falla, avisar de que la cuenta quedó creada, FR-013), quitar/reasignar con motivo e historial
- [x] T067 Crear (H3) `apps/web/src/app/(comerciante)/layout.tsx` (solo `COMERCIANTE`, como `(admin)/layout.tsx`), `apps/web/src/app/(comerciante)/mi-puesto/page.tsx` (lista; con un solo puesto redirige; sin puestos, aviso de contactar a la administración) y `apps/web/src/app/(comerciante)/mi-puesto/[id]/page.tsx` (tienda: datos, horario, abrir/cerrar; solo lectura con aviso si SUSPENDIDO; abrir deshabilitado si INACTIVO; 403 → "no tienes acceso a este puesto")
- [x] T068 Añadir a `apps/web/src/components/nav-rol.tsx` "Puestos" y "Sectores" para `ADMIN` y "Mi puesto" para `COMERCIANTE` (FR-028), y redirigir al comerciante a `/mi-puesto` tras iniciar sesión si la 001 redirige por rol
- [x] T069 Escribir `apps/web/e2e/mercado.spec.ts` (Playwright, 375 px): (1) el admin crea sector y puesto, crea un comerciante y lo asocia, y activa el puesto; (2) el comerciante edita la tienda y la abre; (3) RB-01: el comerciante abre `/mi-puesto/<id de B>` y `/mi-puesto/<uuid inexistente>` y ve la misma pantalla "No tienes acceso a este puesto"; (4) con su puesto SUSPENDIDO ve la tienda en solo lectura con aviso, sin botones de editar ni abrir; en cada pantalla, sin desplazamiento horizontal a 360, 375 y 412 px (SC-009)

**Checkpoint**: `pnpm test:web:e2e` en verde; prueba manual en un celular; parada y revisión.

---

## Phase 8: Cierre — semilla, despliegue y evidencia

- [x] T070 [P] Crear `apps/api/src/scripts/seed-mercado-local.ts` (solo local, con la misma protección que `seed-admin-local.ts`; idempotente): 10 sectores, 200 puestos y 5 comerciantes activados con contraseña local, el primero asociado a dos (research R13, ampliado el 2026-11-13), el script `db:seed-mercado-local` en `apps/api/package.json`, `dev:seed-market` en la raíz y las credenciales en `docs/despliegue.md` §0
- [ ] T071 Medir el plano (SC-008): crear `apps/api/test/carga/plano-200.e2e-spec.ts` ("SC-008 ...") que siembre por API 10 sectores y 200 puestos (con tiendas y 50 comerciantes asociados) y mida `GET /stalls` del admin (mediana y p95 de 30 peticiones tras 3 de calentamiento) contra el presupuesto de servidor de 1 s; y en la URL pública, medir con Chrome DevTools en perfil móvil ("Fast 4G", 375 px) que `/admin/puestos` se muestra completo en menos de 2 s, anotándolo en `docs/evidencias/002.md` _(2026-11-13: prueba de servidor creada y en verde, y medición del navegador hecha en local con un build de producción; falta la URL pública)_
- [x] T072 Ejecutar `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm test`, `pnpm test:e2e` y `pnpm test:web:e2e`; corregir lo que falle sin debilitar pruebas
- [x] T073 Recorrer en local el [quickstart](quickstart.md) §3 completo (14 pasos, incluido el 10b) y §4 (RB-01 a mano)
- [ ] T074 Tras CI en verde y el merge, aplicar la migración en Supabase con `supabase db push` (confirmar con el usuario antes) y comprobar el despliegue en Render y Vercel
- [ ] T075 Repetir en la URL pública desde un celular real los pasos 1–12 del quickstart §3 y registrar resultados, capturas y salidas de pruebas en `docs/evidencias/002.md`, comprobando uno por uno los criterios SC-001 a SC-010

---

## Dependencias y orden de ejecución

### Fases

- **Fase 1 → Fase 2**: los esquemas, códigos y acciones son necesarios para el esquema de BD (T006 → T012).
- **Fase 2** bloquea todas las historias.
- **US1 (fase 3)** es la base de las demás: sin puestos no hay asociación ni tienda.
- **US2 (fase 4)** depende de US1 (puestos, cambio de estado reutilizado al quitar el comerciante).
- **US3 (fase 5)** depende de US2 (un comerciante necesita un puesto asociado para tener tienda).
- **US4 (fase 6)** depende de US3 (prueba las rutas `/me/stalls`).
- **Web (fase 7)** depende de la API de cada historia: T064–T065 tras US1, T066 tras US2, T067 tras US3–US4.
- **Cierre (fase 8)** tras todo lo anterior; T070 puede adelantarse en cualquier momento tras la fase 2; T071 necesita la fase 3 (plano) y la 4 (asociación).

### Dentro de cada fase

Pruebas (deben fallar) → dominio → repositorios → casos de uso → controladores → pruebas en verde.

## Oportunidades de paralelismo

- Fase 1: T001, T002, T004, T005, T006, T009 y T010 en paralelo; T003 tras T002; T008 tras T006–T007.
- Fase 2: T013, T017, T018 y T020 en paralelo tras T011–T012; T015–T016 en paralelo con 2.1.
- US1: T021–T024 juntos; luego T028 y T029 en paralelo.
- US2: T035–T039 juntos.
- US3: T048 y T049 juntos.
- US4: T055–T058 juntos.
- Web: T062 y T063 en paralelo; luego una pantalla por historia.

### Ejemplo: Historia 1

```text
En paralelo: T021 estado-puesto.spec.ts · T022 tienda.spec.ts · T023 market-sectores.e2e · T024 market-puestos.e2e
Después:     T026 → T027 → (T028 ∥ T029) → T030 → T031 → T032 → T033 → T034
```

## Estrategia de implementación

1. **MVP (fases 1–3):** el admin organiza el mercado y ve el plano. Ya demuestra el entregable D4 del plan de 30 días.
2. **Fases 4–6:** asociación, tienda y RB-01. Completa el entregable D5: "comerciante gestiona su puesto".
3. **Fases 7–8:** pantallas a 375 px, despliegue y evidencia (definición de terminado de la constitución).

Cada fase termina con sus pruebas en verde y una parada para revisión.

## Notas

- Las pruebas no se debilitan, saltan ni borran para que pasen (CLAUDE.md).
- Si aparece algo no previsto, se detiene y se propone el cambio en spec/plan antes de seguir.
- Commits convencionales por fase: `feat(002): …`, `test(002): …`.
