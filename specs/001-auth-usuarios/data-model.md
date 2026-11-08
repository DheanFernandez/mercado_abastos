# Modelo de datos: 001-auth-usuarios

PostgreSQL (Supabase). Esquema `public`, definido en TypeScript con Drizzle dentro de cada módulo y
migrado con Supabase CLI (ADR-006). Todas las tablas: `ENABLE ROW LEVEL SECURITY` sin políticas (R10).
Fechas en `timestamptz` (UTC); la web las muestra en hora de Lima.

| Tabla                  | Módulo  | Para qué                                        |
| ---------------------- | ------- | ----------------------------------------------- |
| `users`                | `auth`  | Cuentas, rol, estado y hash de la contraseña    |
| `auth_sessions`        | `auth`  | Una fila por sesión abierta (dispositivo)       |
| `auth_refresh_tokens`  | `auth`  | Refresh tokens de cada sesión (rotación)        |
| `auth_one_time_tokens` | `auth`  | Enlaces de activación y recuperación            |
| `account_status_log`   | `auth`  | Historial de suspensiones y reactivaciones      |
| `audit_log`            | `audit` | Registro inmutable de acciones críticas (RB-12) |

Estado efímero en Redis (no es fuente de verdad; ver [research.md](research.md) R2 y R5):
`sess:{sid}`, `auth:fail:{h}`, `auth:lock:{h}`, `rl:{accion}:{ip}`, colas BullMQ `email`.

---

## Enums (PostgreSQL y `@mercado/shared`)

| Enum             | Valores                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| `user_role`      | `CLIENTE`, `COMERCIANTE`, `REPARTIDOR`, `ADMIN`                                                |
| `account_status` | `PENDIENTE_ACTIVACION`, `ACTIVA`, `SUSPENDIDA`                                                 |
| `created_via`    | `AUTORREGISTRO`, `ADMIN`, `SEED`                                                               |
| `token_purpose`  | `ACTIVACION`, `RECUPERACION`                                                                   |
| `revoke_reason`  | `LOGOUT`, `REUSO_REFRESH`, `RESTABLECIMIENTO`, `CAMBIO_CONTRASENA`, `CAMBIO_ROL`, `SUSPENSION` |
| `status_action`  | `SUSPENDER`, `REACTIVAR`                                                                       |

`AccionAuditoria` (texto con `CHECK` en `audit_log.action`), uno por evento de FR-034:
`REGISTRO`, `LOGIN_OK`, `LOGIN_FALLIDO`, `LOGOUT`, `REFRESH_REUSO_DETECTADO`, `RECUPERACION_SOLICITADA`,
`RECUPERACION_USADA`, `CONTRASENA_CAMBIADA`, `USUARIO_CREADO`, `ACTIVACION_ENVIADA`,
`ACTIVACION_REENVIADA`, `CUENTA_ACTIVADA`, `USUARIO_CORREGIDO`, `ROL_CAMBIADO`, `CUENTA_SUSPENDIDA`,
`CUENTA_REACTIVADA`, `ACCESO_DENEGADO`.

---

## `users`

| Columna               | Tipo             | Reglas                                                               |
| --------------------- | ---------------- | -------------------------------------------------------------------- |
| `id`                  | `uuid` PK        | `gen_random_uuid()`                                                  |
| `email`               | `text`           | `NOT NULL`, `UNIQUE`; `CHECK (email = lower(btrim(email)))` (FR-003) |
| `name`                | `text`           | `NOT NULL`; `CHECK (char_length(name) BETWEEN 2 AND 100)`            |
| `phone`               | `text`           | `NOT NULL`; `CHECK (phone ~ '^9[0-9]{8}$')`; **no único** (FR-003)   |
| `role`                | `user_role`      | `NOT NULL`                                                           |
| `status`              | `account_status` | `NOT NULL`                                                           |
| `password_hash`       | `text`           | argon2id (formato PHC); nulo hasta la activación                     |
| `created_via`         | `created_via`    | `NOT NULL`                                                           |
| `created_by`          | `uuid`           | FK `users(id)`; nulo en autorregistro y semilla                      |
| `created_at`          | `timestamptz`    | `NOT NULL DEFAULT now()`                                             |
| `updated_at`          | `timestamptz`    | `NOT NULL DEFAULT now()`                                             |
| `activated_at`        | `timestamptz`    | Fecha en que pasó a `ACTIVA` por primera vez                         |
| `password_changed_at` | `timestamptz`    |                                                                      |

Restricciones adicionales:

- `CHECK (status <> 'ACTIVA' OR password_hash IS NOT NULL)` y
  `CHECK (status <> 'PENDIENTE_ACTIVACION' OR password_hash IS NULL)` (una cuenta `SUSPENDIDA` puede
  tener o no contraseña, según si llegó a activarse)
- `CHECK (role <> 'CLIENTE' OR created_via = 'AUTORREGISTRO')` — el admin no crea clientes (FR-022)
- `CHECK (created_via <> 'AUTORREGISTRO' OR role = 'CLIENTE')` — el registro solo crea clientes (FR-004, FR-006)
- Índices: `(role, status)`; trigram o `ILIKE` sobre `name`/`email` para la búsqueda del admin (FR-025)
  — a esta escala basta `ILIKE` sin índice especial.

### Máquina de estados de la cuenta (dominio `auth`)

```
                 alta por admin                         activar (enlace válido)
  (nada) ─────────────────────────▶ PENDIENTE_ACTIVACION ───────────────────────▶ ACTIVA
    │                                      │                                      ▲  │
    │ registro / semilla                   │ suspender (motivo)                   │  │ suspender (motivo)
    └──────────────────────────────────────┼──────────────▶ SUSPENDIDA ◀──────────┼──┘
                                           │                    │ reactivar (motivo)
                                           │                    ├──▶ ACTIVA (si tiene contraseña)
                                           │                    └──▶ PENDIENTE_ACTIVACION (si no la tiene)
```

- Transiciones no listadas se rechazan en el dominio (principio VIII).
- Suspender: nunca a sí mismo (FR-026). Revoca sesiones e invalida tokens pendientes (FR-027).
- Reactivar una cuenta que nunca se activó la devuelve a `PENDIENTE_ACTIVACION`; el admin reenvía el
  enlace (FR-021a).

### Reglas de dominio sobre el rol

- Cambio de rol solo entre `COMERCIANTE`, `REPARTIDOR` y `ADMIN`; nunca desde ni hacia `CLIENTE`; nunca el
  propio (FR-024). Revoca todas las sesiones del usuario (FR-016).
- Quitar el rol `ADMIN` a un admin `ACTIVA` exige que quede otro admin `ACTIVA`, con el mismo bloqueo común
  que la suspensión (FR-024, research R11b).
- Corrección del email solo en `PENDIENTE_ACTIVACION` (FR-025a).

---

## `auth_sessions`

| Columna                | Tipo            | Reglas                                                   |
| ---------------------- | --------------- | -------------------------------------------------------- |
| `id`                   | `uuid` PK       | Es el `sid` del JWT                                      |
| `user_id`              | `uuid`          | FK `users(id)`, `NOT NULL`                               |
| `created_at`           | `timestamptz`   | `NOT NULL DEFAULT now()`                                 |
| `last_activity_at`     | `timestamptz`   | `NOT NULL`                                               |
| `idle_timeout_seconds` | `integer`       | `NOT NULL`, `> 0`; fijado por rol al crear (FR-015)      |
| `absolute_expires_at`  | `timestamptz`   | `NOT NULL`; `created_at + 30 días` (configurable)        |
| `revoked_at`           | `timestamptz`   |                                                          |
| `revoke_reason`        | `revoke_reason` | `CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))` |
| `ip`                   | `inet`          | IP del inicio de sesión                                  |
| `user_agent`           | `text`          | Truncado a 300 caracteres                                |

- **Sesión válida** ⇔ `revoked_at IS NULL AND now() < absolute_expires_at AND now() < last_activity_at +
idle_timeout_seconds` y el usuario está `ACTIVA`.
- Índice parcial `(user_id) WHERE revoked_at IS NULL` para revocar todas las de un usuario.
- Las sesiones caducadas no se borran (sirven de historial). Se pueden purgar más adelante.

## `auth_refresh_tokens`

| Columna          | Tipo          | Reglas                             |
| ---------------- | ------------- | ---------------------------------- |
| `id`             | `uuid` PK     |                                    |
| `session_id`     | `uuid`        | FK `auth_sessions(id)`, `NOT NULL` |
| `token_hash`     | `char(64)`    | `UNIQUE`, SHA-256 en hex           |
| `created_at`     | `timestamptz` | `NOT NULL DEFAULT now()`           |
| `rotated_at`     | `timestamptz` | Nulo = token vigente de la sesión  |
| `replaced_by_id` | `uuid`        | FK `auth_refresh_tokens(id)`       |

- Índice único parcial `(session_id) WHERE rotated_at IS NULL`: como mucho un token vigente por sesión.
- Rotación: `UPDATE ... SET rotated_at = now() WHERE id = $1 AND rotated_at IS NULL` + `INSERT` del
  nuevo, en la misma transacción. 0 filas ⇒ reutilización (margen de 20 s, si no, revocar la sesión).

## `auth_one_time_tokens`

| Columna          | Tipo            | Reglas                                                    |
| ---------------- | --------------- | --------------------------------------------------------- |
| `id`             | `uuid` PK       |                                                           |
| `user_id`        | `uuid`          | FK `users(id)`, `NOT NULL`                                |
| `purpose`        | `token_purpose` | `NOT NULL`                                                |
| `token_hash`     | `char(64)`      | `UNIQUE`                                                  |
| `sent_to`        | `text`          | Email al que se envió (útil si el admin corrige el email) |
| `created_at`     | `timestamptz`   | `NOT NULL DEFAULT now()`                                  |
| `expires_at`     | `timestamptz`   | `NOT NULL`; +30 min (recuperación) o +72 h (activación)   |
| `used_at`        | `timestamptz`   |                                                           |
| `invalidated_at` | `timestamptz`   | Al emitir uno nuevo, suspender o corregir el email        |

- Índice único parcial `(user_id, purpose) WHERE used_at IS NULL AND invalidated_at IS NULL`: solo el
  último enlace emitido es válido (FR-018, FR-021a). Emitir uno nuevo invalida el anterior en la misma
  transacción.

## `account_status_log`

| Columna      | Tipo            | Reglas                                                    |
| ------------ | --------------- | --------------------------------------------------------- |
| `id`         | `uuid` PK       |                                                           |
| `user_id`    | `uuid`          | FK `users(id)`, `NOT NULL`                                |
| `action`     | `status_action` | `NOT NULL`                                                |
| `reason`     | `text`          | `CHECK (char_length(reason) BETWEEN 5 AND 500)`           |
| `admin_id`   | `uuid`          | FK `users(id)`, `NOT NULL`; `CHECK (admin_id <> user_id)` |
| `created_at` | `timestamptz`   | `NOT NULL DEFAULT now()`                                  |

---

## `audit_log` (módulo `audit`)

| Columna       | Tipo          | Reglas                                                                                                                  |
| ------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `id`          | `bigint`      | `GENERATED ALWAYS AS IDENTITY` PK                                                                                       |
| `occurred_at` | `timestamptz` | `NOT NULL DEFAULT now()`                                                                                                |
| `actor_id`    | `uuid`        | Usuario que actúa; nulo si es un visitante. **Sin FK** (el registro debe sobrevivir a cualquier cambio en `users`)      |
| `actor_role`  | `text`        | Rol del actor en ese momento                                                                                            |
| `action`      | `text`        | `NOT NULL`; `CHECK` con la lista de `AccionAuditoria`                                                                   |
| `entity_type` | `text`        | `NOT NULL` (`USUARIO`, `SESION`, `EMAIL`, `RUTA`)                                                                       |
| `entity_id`   | `text`        | `NOT NULL` (uuid; email normalizado en `LOGIN_FALLIDO` y en `CONTRASENA_CAMBIADA` rechazado; ruta en `ACCESO_DENEGADO`) |
| `ip`          | `inet`        | IP de origen (R3)                                                                                                       |
| `result`      | `text`        | `CHECK (result IN ('OK', 'RECHAZADO'))`                                                                                 |
| `details`     | `jsonb`       | `NOT NULL DEFAULT '{}'`; sin secretos (FR-037)                                                                          |
| `request_id`  | `text`        | Correlación con logs                                                                                                    |

- Inmutable: triggers `BEFORE UPDATE OR DELETE` (por fila) y `BEFORE TRUNCATE` (por sentencia) que
  lanzan `audit_log es de solo inserción` (FR-036). Añadidos a mano en la migración (R6).
- Índices: `(occurred_at)`; `(action, entity_id, occurred_at DESC)` para el respaldo del bloqueo por
  email (R5) y la futura consulta de la spec 016.
- `details` por acción (ejemplos): `CUENTA_SUSPENDIDA` → `{ motivo }`; `ROL_CAMBIADO` →
  `{ rolAnterior, rolNuevo }`; `USUARIO_CORREGIDO` → `{ cambios: { campo: { antes, despues } } }`;
  `LOGIN_FALLIDO` → `{ causa: "CREDENCIALES" | "BLOQUEO" | "SUSPENDIDA" | "PENDIENTE" }`;
  `CONTRASENA_CAMBIADA` con resultado `RECHAZADO` → `{ causa: "CONTRASENA_ACTUAL" }` (entidad `EMAIL`);
  `ACCESO_DENEGADO` → `{ metodo, ruta, rolesPermitidos }`.
- Fallos que cuentan para el bloqueo de FR-010 (`LOGIN_FALLIDO` con causa `CREDENCIALES` o `PENDIENTE`, y
  `CONTRASENA_CAMBIADA` rechazado con causa `CONTRASENA_ACTUAL`) y eventos que lo reinician: ver research R5. El índice
  `(action, entity_id, occurred_at DESC)` sirve para ambos recuentos.
- `ACCESO_DENEGADO` se registra solo cuando el rol no permite la acción (guard de roles). El 403
  `CUENTA_SUSPENDIDA` del login se audita como `LOGIN_FALLIDO` (causa `SUSPENDIDA`), y el 403
  `ORIGEN_NO_PERMITIDO` de `refresh`/`logout` no se audita (no es una acción de FR-034).

---

## Validaciones compartidas (`@mercado/shared`)

| Campo                | Regla (FR-005)                                                                   |
| -------------------- | -------------------------------------------------------------------------------- |
| `email`              | `trim` + minúsculas; formato email; máx. 254                                     |
| `name`               | `trim`; 2–100 caracteres                                                         |
| `phone`              | `^9\d{8}$` (se aceptan espacios en la entrada y se eliminan)                     |
| `password`           | 8–128 caracteres (se cuentan puntos de código, admite espacios, tildes y emojis) |
| `reason` (motivo)    | `trim`; 5–500 caracteres                                                         |
| `role` (alta/cambio) | `COMERCIANTE` \| `REPARTIDOR` \| `ADMIN`                                         |
