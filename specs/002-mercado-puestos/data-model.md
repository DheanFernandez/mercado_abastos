# Data Model: Mercado, puestos, comerciantes y tiendas virtuales

**Spec**: [spec.md](spec.md) | **Research**: [research.md](research.md)

Todas las tablas son del módulo `market` (solo sus repositorios las usan), viven en `public`, tienen RLS
activado sin políticas (001-R10) y se crean con una migración generada por Drizzle en
`supabase/migrations/<timestamp>_mercado_puestos.sql` (ADR-006). Fechas `timestamptz`; ids `uuid`
(`gen_random_uuid()`), salvo los historiales, que usan `bigint` de identidad como `audit_log`.

## Diagrama

```text
sectors 1 ──< stalls 1 ── 1 stores
                 │  └──< stall_status_log
                 └──< stall_assignments >── users (auth)
stalls.merchant_id >── users (auth)      (FK de seguridad, R3)
```

## `sectors` — Sector

| Columna                    | Tipo                 | Reglas                                                                                    |
| -------------------------- | -------------------- | ----------------------------------------------------------------------------------------- |
| `id`                       | uuid PK              |                                                                                           |
| `name`                     | text not null        | recortado; `CHECK char_length between 2 and 50`; `UNIQUE (lower(name))` → `NOMBRE_EN_USO` |
| `description`              | text null            | `CHECK char_length <= 200`                                                                |
| `created_at`, `updated_at` | timestamptz not null |                                                                                           |

- Eliminar: solo si no tiene puestos (FR-002). `stalls.sector_id` usa `ON DELETE RESTRICT` como respaldo;
  el caso de uso comprueba antes y responde `OPERACION_NO_PERMITIDA` / `SECTOR_CON_PUESTOS`.

## `stalls` — Puesto

| Columna                    | Tipo                               | Reglas                                                                                                             |
| -------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`                       | uuid PK                            |                                                                                                                    |
| `code`                     | text not null                      | `UNIQUE`; `CHECK code ~ '^[A-Z0-9-]{2,12}$'`; inmutable (FR-004; el repositorio no tiene operación para cambiarlo) |
| `sector_id`                | uuid not null                      | FK `sectors(id)` `ON DELETE RESTRICT`                                                                              |
| `number`                   | text not null                      | `CHECK number ~ '^[A-Z0-9-]{1,10}$'`; `UNIQUE (sector_id, number)`                                                 |
| `status`                   | text not null default `'INACTIVO'` | `CHECK status in ('ACTIVO','INACTIVO','SUSPENDIDO')`                                                               |
| `merchant_id`              | uuid null                          | FK `users(id)` `ON DELETE RESTRICT`; índice                                                                        |
| `created_at`, `updated_at` | timestamptz not null               |                                                                                                                    |

- `CHECK (status <> 'ACTIVO' OR merchant_id IS NOT NULL)` (FR-006, red de seguridad).
- `merchant_id` es el comerciante vigente; coincide siempre con la asociación abierta de
  `stall_assignments` (ambos se escriben en la misma transacción).
- No se borran filas (FR-008).

### Máquina de estados (FR-006, research R8)

Las seis transiciones entre estados distintos están permitidas, con estas condiciones (tabla completa en
research R8):

- Transición al mismo estado → `TRANSICION_INVALIDA`.
- `→ SUSPENDIDO` y `SUSPENDIDO →` exigen motivo de 5 a 500 caracteres.
- `→ ACTIVO` exige comerciante (`OPERACION_NO_PERMITIDA` / `PUESTO_SIN_COMERCIANTE`).
- `→ INACTIVO` y `→ SUSPENDIDO` cierran la tienda en la misma transacción (FR-007).

## `stall_status_log` — Cambio de estado del puesto

| Columna                    | Tipo                               | Reglas                                                               |
| -------------------------- | ---------------------------------- | -------------------------------------------------------------------- |
| `id`                       | bigint identity PK                 |                                                                      |
| `stall_id`                 | uuid not null                      | FK `stalls(id)`                                                      |
| `from_status`, `to_status` | text not null                      | mismos valores que `stalls.status`; `CHECK from_status <> to_status` |
| `reason`                   | text null                          | `CHECK reason is null or char_length(reason) between 5 and 500`      |
| `cause`                    | text not null                      | `CHECK cause in ('ADMIN','DESASOCIACION')`                           |
| `admin_id`                 | uuid not null                      | FK `users(id)`                                                       |
| `occurred_at`              | timestamptz not null default now() | índice `(stall_id, occurred_at desc)`                                |

## `stall_assignments` — Asociación puesto–comerciante

| Columna        | Tipo                               | Reglas                                                                 |
| -------------- | ---------------------------------- | ---------------------------------------------------------------------- |
| `id`           | bigint identity PK                 |                                                                        |
| `stall_id`     | uuid not null                      | FK `stalls(id)`                                                        |
| `merchant_id`  | uuid not null                      | FK `users(id)`                                                         |
| `started_at`   | timestamptz not null default now() |                                                                        |
| `assigned_by`  | uuid not null                      | FK `users(id)` (admin)                                                 |
| `start_reason` | text null                          | motivo de la reasignación que la abrió; null en una asociación inicial |
| `ended_at`     | timestamptz null                   |                                                                        |
| `ended_by`     | uuid null                          | FK `users(id)`                                                         |
| `end_reason`   | text null                          | `CHECK char_length between 5 and 500`                                  |

- `CHECK ((ended_at is null) = (ended_by is null) and (ended_at is null) = (end_reason is null))`.
- Índice único parcial `UNIQUE (stall_id) WHERE ended_at IS NULL`: una asociación vigente por puesto
  (FR-011, FR-015).
- Índice `(merchant_id) WHERE ended_at IS NULL`: puestos vigentes de un comerciante (FR-016 y "Mi puesto").
- Reasignar = cerrar la vigente (`ended_*` con el motivo) y abrir otra (`start_reason` con el mismo motivo)
  en la misma transacción.

## `stores` — Tienda virtual

| Columna       | Tipo                           | Reglas                                                                                       |
| ------------- | ------------------------------ | -------------------------------------------------------------------------------------------- |
| `stall_id`    | uuid PK                        | FK `stalls(id)`; 1:1 con el puesto, creada en la misma transacción (FR-018)                  |
| `name`        | text not null                  | `CHECK char_length between 2 and 60`; inicial `'Puesto '                                     |     | code` |
| `description` | text null                      | `CHECK char_length <= 500`                                                                   |
| `hours`       | jsonb not null                 | `CHECK jsonb_array_length(hours) = 7`; forma validada con zod (R9); inicial: 7 días cerrados |
| `is_open`     | boolean not null default false | marcada como abierta por el comerciante                                                      |
| `image_path`  | text null                      | sin escritura en esta spec (la subida es de la spec 003)                                     |
| `updated_at`  | timestamptz not null           |                                                                                              |
| `updated_by`  | uuid null                      | FK `users(id)`                                                                               |

- Invariante FR-022 (no expresable como `CHECK`, research R5): `is_open = true` ⇒ el puesto está ACTIVO con
  comerciante. Se mantiene porque toda escritura bloquea antes la fila del puesto.

### Horario (`hours`)

```text
[
  { "day": "LUNES",   "closed": false, "opensAt": "06:00", "closesAt": "14:00" },
  { "day": "MARTES",  "closed": true },
  … siete entradas, LUNES … DOMINGO, en ese orden
]
```

`opensAt` y `closesAt` con formato `HH:MM` (00:00–23:59), `opensAt < closesAt`; hora de Lima sin zona.

## Valores derivados (no se guardan)

- **`abiertaEfectiva`** (FR-022, research R6) = `stores.is_open` ∧ `stalls.status = 'ACTIVO'` ∧ estado de la
  cuenta del comerciante = `ACTIVA` (de `DirectorioUsuarios.resumenes`, módulo `auth`).
- **`motivoCerrada`** (solo para el plano y "Mi tienda"): `MARCADA_CERRADA` | `PUESTO_INACTIVO` |
  `PUESTO_SUSPENDIDO` | `SIN_COMERCIANTE` | `COMERCIANTE_SUSPENDIDO` | `COMERCIANTE_PENDIENTE`, o null si
  está abierta.

## Cambios en tablas existentes

- `audit_log`: el `CHECK audit_log_action_valida` incluye las acciones nuevas de research R10.
- Ningún cambio en tablas de `auth`; FR-016 se añade como comprobación en el caso de uso de cambio de rol
  (research R2).

## Mapa de requisitos

| Requisito              | Dónde se garantiza                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| FR-001, FR-002         | `sectors` (`UNIQUE lower(name)`), FK `RESTRICT` + caso de uso                                              |
| FR-003, FR-004         | `stalls` (`UNIQUE code`, `UNIQUE (sector_id, number)`, CHECK de formato), repositorio sin cambio de código |
| FR-005, FR-006, FR-007 | `stalls.status` + `CHECK` activo⇒comerciante, `estado-puesto.ts`, `stall_status_log`                       |
| FR-011, FR-015, FR-017 | `stall_assignments` (único parcial), bloqueo de usuario y puesto                                           |
| FR-018 – FR-023        | `stores`, bloqueo de la fila del puesto                                                                    |
| FR-029, FR-030         | `audit_log` con la `tx` del caso de uso                                                                    |
