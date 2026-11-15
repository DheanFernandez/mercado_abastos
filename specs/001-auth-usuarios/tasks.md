---
description: 'Lista de tareas de 001-auth-usuarios'
---

# Tasks: Usuarios, autenticación, roles y auditoría base

**Input**: documentos de diseño en `specs/001-auth-usuarios/` ([spec.md](spec.md), [plan.md](plan.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/openapi.yaml](contracts/openapi.yaml),
[quickstart.md](quickstart.md)).

**Tests**: obligatorias (constitución, principio XI). En cada fase las pruebas se escriben **antes** que el
código que prueban y deben fallar primero. Cada prueba lleva en el nombre el requisito que verifica
(`"FR-010 ..."`, `"RB-12 ..."`, `"SC-003 ..."`, `"R2 ..."`, `"Principio V ..."`).

**Organización**: configuración → base común → una fase por historia en orden de prioridad (P1: H1–H4,
P2: H5–H7, P3: H8) → cierre (pantallas móviles, despliegue, evidencia). Las historias se verifican por API
en su fase; las pantallas se construyen y validan a 360–412 px en la fase de cierre, como pidió el usuario.

**Revisión**: todo el diff toca autenticación y permisos. Al terminar cada fase: parar, resumir y esperar la
revisión explícita del usuario (CLAUDE.md).

## Formato: `[ID] [P?] [Historia] Descripción`

- **[P]**: se puede hacer en paralelo (archivos distintos, sin dependencias pendientes).
- **[USn]**: historia de la spec (US1 = Historia 1, …, US8 = Historia 8).

## Convenciones de rutas

- API: `apps/api/src/modules/<modulo>/{domain,application,infrastructure,presentation}/`.
- Pruebas unitarias junto al código (`*.spec.ts`, `pnpm test`); integración en `apps/api/test/*.e2e-spec.ts`
  (`pnpm --filter api test:e2e`, contra PostgreSQL 17 y Redis 7 reales).
- Compartido: `packages/shared/src/`. Web: `apps/web/src/`. E2E móvil: `tests/e2e/`. Carga: `tests/carga/`.

---

## Phase 1: Configuración

**Propósito**: dependencias, infraestructura de pruebas y CI.

- [x] T001 Instalar en `apps/api/package.json` las dependencias `jose`, `@node-rs/argon2`, `bullmq`, `@nestjs/swagger`, `cookie-parser` y (dev) `@types/cookie-parser`; comprobar que `pnpm --filter api build` compila y que `@nestjs/swagger` arranca con NestJS 12 y `@node-rs/argon2` carga en Node 24 (Windows). Si alguna falla, aplicar el plan B de la tabla de riesgos de plan.md y anotarlo en research.md antes de seguir
- [x] T002 [P] Añadir `zod` (^4, misma versión que la API) como dependencia y `vitest` como devDependency en `packages/shared/package.json`, con script `test` y `packages/shared/vitest.config.ts` (incluye `src/**/*.spec.ts`)
- [x] T003 [P] Crear `docker-compose.test.yml` en la raíz con `postgres:17-alpine` (puerto 54329) y `redis:7-alpine` (puerto 63799), datos en `tmpfs` y healthchecks; añadir scripts `test:infra:up` y `test:infra:down` en `package.json` de la raíz
- [x] T004 Crear `apps/api/test/setup/global-setup.ts`: crea una BD de prueba limpia y aplica en orden `supabase/migrations/*.sql` con postgres.js; registrarlo en `apps/api/vitest.config.e2e.ts` junto con las variables de prueba (`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `EMAIL_PROVIDER=console`, `APP_WEB_URL`, `NODE_ENV=test`) y `fileParallelism: false`
- [x] T005 [P] Añadir a `.github/workflows/ci.yml` el job `integracion` con `services` `postgres:17-alpine` y `redis:7-alpine` (`--health-cmd`), que ejecute `pnpm --filter @mercado/shared build` y `pnpm --filter api test:e2e`, en paralelo con el job `ci`

**Punto de control**: `pnpm install`, `pnpm build` y `pnpm test` en verde; `pnpm test:infra:up` levanta ambos contenedores sanos; `pnpm --filter api test:e2e` ejecuta la prueba existente `test/app.e2e-spec.ts` contra la BD de Docker; el job `integracion` aparece y pasa en un PR de prueba.

---

## Phase 2: Base común (bloquea todas las historias)

**Propósito**: contratos compartidos, configuración, HTTP común, esquema y migración, módulo `audit`,
sesión y guards, y adaptador de correo.

**⚠️ Ninguna historia empieza hasta cerrar esta fase.**

### 2.1 Contratos compartidos (`@mercado/shared`)

- [x] T006 [P] Escribir `packages/shared/src/auth/schemas.spec.ts`: "FR-003 normaliza el email con trim y minúsculas", "FR-005 rechaza nombre fuera de 2–100, email inválido, teléfono que no sea 9 dígitos empezando por 9 y contraseña fuera de 8–128", "FR-005 cuenta la contraseña por puntos de código y admite espacios, tildes y emojis", "FR-005 elimina espacios del teléfono", "FR-026 motivo de 5 a 500 caracteres", "FR-024 rol gestionable solo COMERCIANTE, REPARTIDOR o ADMIN", "FR-041 los mensajes de error están en español y nombran el campo"
- [x] T007 [P] Crear `packages/shared/src/auth/enums.ts` (`Rol`, `EstadoCuenta`, `CreadoVia`, `RolGestionable`, como en el contrato), `packages/shared/src/audit/acciones.ts` (`AccionAuditoria`, los 17 valores de data-model.md) y `packages/shared/src/errors.ts` (`CodigoError`, `ErrorResponse` con el formato `{ statusCode, code, message, details? }`)
- [x] T008 Crear `packages/shared/src/auth/schemas.ts` con `registroSchema`, `loginSchema`, `olvideSchema`, `restablecerSchema`, `activarSchema`, `perfilSchema`, `cambioContrasenaSchema`, `altaUsuarioSchema`, `correccionUsuarioSchema`, `cambioRolSchema`, `motivoSchema`, `filtroUsuariosSchema` (reglas de data-model.md, mensajes en español) y `packages/shared/src/auth/types.ts` con los tipos de respuesta del contrato; exportarlos en `packages/shared/src/index.ts` (hace pasar T006)

### 2.2 Configuración y HTTP común (API)

- [x] T009 [P] Ampliar `apps/api/src/config/env.schema.spec.ts`: "R2/R5 aplica valores por defecto a AUTH_* (TTL, inactividad admin 1800 s y resto 604800 s, máximo 30 días, 5 fallos, 15 min y los seis límites por IP: registro 5/h, login 20/15 min, refresh 120/15 min, logout 60/15 min, recuperación 5/h, activación y restablecimiento 10/h)", "R4 rechaza ARGON2_* por debajo del mínimo de OWASP", "R7 EMAIL_PROVIDER=brevo exige BREVO_API_KEY y EMAIL_FROM", "R3 APP_WEB_URL y ORIGIN_SECRET (≥ 32) obligatorias en producción", "el mensaje de error no incluye valores de las variables"
- [x] T010 Implementar en `apps/api/src/config/env.schema.ts` las variables nuevas (`APP_WEB_URL`, `ORIGIN_SECRET`, `COOKIE_SECURE`, `EMAIL_PROVIDER`, `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `ARGON2_*`, `AUTH_*`) y documentarlas en `apps/api/.env.example` (hace pasar T009)
- [x] T011 [P] Escribir pruebas unitarias en `apps/api/src/common/http/client-ip.spec.ts` ("R3 usa x-real-ip solo si x-origin-secret coincide", "R3 sin secreto válido usa la IP del proxy de Render"), `apps/api/src/common/http/http-exception.filter.spec.ts` ("ADR-004 responde { statusCode, code, message, details? }", "FR-041 un error inesperado no expone detalles técnicos") y `apps/api/src/common/validation/zod.pipe.spec.ts` ("FR-041 convierte errores zod en 400 VALIDACION con details.campos [{ campo, mensaje }]")
- [x] T012 [P] Implementar `apps/api/src/common/http/app-exception.ts` (excepción con `CodigoError`), `apps/api/src/common/http/http-exception.filter.ts`, `apps/api/src/common/http/client-ip.ts` (comparación de tiempo constante con `crypto.timingSafeEqual`) y `apps/api/src/common/validation/zod.pipe.ts` (hace pasar T011)
- [x] T013 Implementar `apps/api/src/common/http/request-id.middleware.ts` (genera o acepta `X-Request-Id`), `apps/api/src/common/http/no-store.middleware.ts` (`Cache-Control: no-store` en `/api/v1`) y `apps/api/src/common/http/contexto-peticion.ts` (decorador que entrega `{ ip, requestId, userAgent }` a los controladores)
- [x] T014 Crear `apps/api/src/app.setup.ts` con `configurarApp(app, config)`: prefijo `api/v1` excluyendo `health` y `health/ready`, `cookie-parser`, `trust proxy` = 1, middlewares de T013, filtro global, Swagger en `/api/docs`, CORS sin credenciales; usarlo en `apps/api/src/main.ts` y en las pruebas; comprobar que `apps/api/test/app.e2e-spec.ts` sigue en verde con `/health`

### 2.3 Esquema y migración

- [x] T015 [P] Crear `apps/api/src/modules/auth/infrastructure/schema.ts` con los enums y las tablas `users`, `auth_sessions`, `auth_refresh_tokens`, `auth_one_time_tokens` y `account_status_log` exactamente como en data-model.md (CHECK, FK, índices y únicos parciales)
- [x] T016 [P] Crear `apps/api/src/modules/audit/infrastructure/schema.ts` con la tabla `audit_log` (identity, CHECK de `action` y `result`, índices `(occurred_at)` y `(action, entity_id, occurred_at DESC)`)
- [x] T017 Reexportar ambos esquemas en `apps/api/src/database/schema/index.ts` y crear `apps/api/src/database/transaction.ts` (tipo `DbTx` y helper `enTransaccion`)
- [x] T018 Escribir `apps/api/test/esquema.e2e-spec.ts`: "FR-036 UPDATE, DELETE y TRUNCATE sobre audit_log fallan con 'audit_log es de solo inserción'", "FR-003 CHECK rechaza un email sin normalizar y UNIQUE rechaza el duplicado", "FR-022 CHECK impide un CLIENTE no autorregistrado y un autorregistro no CLIENTE", "FR-002 CHECK de contraseña según estado", "FR-018 índice parcial: un solo token vigente por usuario y propósito", "R10 RLS habilitado en las 6 tablas" (consulta `pg_class.relrowsecurity`)
- [x] T019 Generar la migración con `pnpm --filter api db:generate` (→ `supabase/migrations/<timestamp>_auth_usuarios.sql`) y añadir a mano: función `audit_log_inmutable()`, triggers `BEFORE UPDATE OR DELETE ... FOR EACH ROW` y `BEFORE TRUNCATE ... FOR EACH STATEMENT`, `ENABLE ROW LEVEL SECURITY` en las 6 tablas y los CHECK o índices parciales que drizzle-kit no genere (hace pasar T018)
- [x] T020 Crear `apps/api/test/setup/test-app.ts`: arranca la app con `configurarApp`, vacía las tablas con `TRUNCATE ... CASCADE` salvo `audit_log`, expone el cliente de BD y permite sobrescribir el reloj y el cliente Redis (uno apuntando a un puerto cerrado para las pruebas sin Redis)

### 2.4 Módulo `audit` (RB-12)

- [x] T021 [P] Escribir `apps/api/src/modules/audit/domain/entrada-auditoria.spec.ts`: "FR-037 el saneo elimina password, token, refreshToken, cookie y authorization en cualquier nivel de details", "FR-035 una entrada exige acción, tipo y id de entidad y resultado OK o RECHAZADO", "FR-035 acepta actor vacío para un visitante"
- [x] T022 [P] Escribir `apps/api/test/audit.e2e-spec.ts`: "FR-038 RB-12 un registro hecho dentro de una transacción revertida no queda guardado", "RB-12 guarda ip, request_id y occurred_at con zona horaria", "R5 contarFallosRecientes cuenta LOGIN_FALLIDO con causa CREDENCIALES y CONTRASENA_CAMBIADA rechazado con causa CONTRASENA_ACTUAL del email dentro de la ventana", "R5 no cuenta los rechazos por BLOQUEO o SUSPENDIDA y sí los de una cuenta PENDIENTE", "R5 FR-019 reinicia el recuento tras el último LOGIN_OK, RECUPERACION_USADA o CUENTA_ACTIVADA del usuario"
- [x] T023 Implementar `apps/api/src/modules/audit/domain/entrada-auditoria.ts` y `apps/api/src/modules/audit/domain/sanear-detalles.ts` (hace pasar T021)
- [x] T024 Implementar el puerto `apps/api/src/modules/audit/application/audit-recorder.port.ts` (`registrar(entrada, tx?)`), `apps/api/src/modules/audit/application/contar-fallos-recientes.ts` (`contarFallosRecientes(emailNormalizado, usuarioId | null, desde)`, reglas de research R5), `apps/api/src/modules/audit/infrastructure/audit-log.repository.ts` (solo `INSERT` y consultas) y `apps/api/src/modules/audit/audit.module.ts`, que exporta el puerto y el contador; registrar `AuditModule` en `apps/api/src/app.module.ts` (hace pasar T022)

### 2.5 Sesión y guards

- [x] T025 [P] Escribir `apps/api/src/modules/auth/domain/estado-cuenta.spec.ts`: "FR-002 VIII transiciones permitidas: alta→PENDIENTE, activar→ACTIVA, suspender desde PENDIENTE o ACTIVA, reactivar→ACTIVA con contraseña o →PENDIENTE sin ella", "VIII cualquier otra transición lanza TRANSICION_INVALIDA"
- [x] T026 [P] Escribir `apps/api/src/modules/auth/domain/sesion.spec.ts`: "FR-015 la inactividad depende del rol (admin 30 min, resto 7 días)", "FR-015 la sesión vence a los 30 días aunque haya actividad", "FR-016 una sesión revocada no es válida", "FR-012 la sesión de una cuenta no ACTIVA no es válida"
- [x] T027 [P] Escribir `apps/api/src/modules/auth/infrastructure/jose-token.service.spec.ts`: "R2 firma HS256 con sub, sid, role, aud mercado-web e iss mercado-api y 15 min", "R2 rechaza firma, aud, iss o exp inválidos"
- [x] T028 Implementar `apps/api/src/modules/auth/domain/rol.ts`, `apps/api/src/modules/auth/domain/estado-cuenta.ts` (máquina de estados), `apps/api/src/modules/auth/domain/usuario.ts` y `apps/api/src/modules/auth/domain/sesion.ts` sin importar NestJS, BD ni Redis (hace pasar T025 y T026)
- [x] T029 Definir los puertos en `apps/api/src/modules/auth/application/ports/`: `usuarios.repository.ts`, `sesiones.repository.ts`, `token.service.ts`, `session-cache.ts`, `password-hasher.ts`, `tokens-un-uso.repository.ts`, `contador-fallos.ts`, `limite-ip.ts`, `reloj.ts`
- [x] T030 [P] Implementar `apps/api/src/modules/auth/infrastructure/jose-token.service.ts` (hace pasar T027) y `apps/api/src/modules/auth/infrastructure/reloj-sistema.ts`
- [x] T031 [P] Implementar `apps/api/src/modules/auth/infrastructure/drizzle-usuarios.repository.ts` y `apps/api/src/modules/auth/infrastructure/drizzle-sesiones.repository.ts` (crear sesión con su refresh token hasheado en SHA-256, buscar sesión con su usuario, `tocarActividad` como mucho una vez por minuto, revocar una o todas las de un usuario)
- [x] T032 [P] Añadir a `apps/api/src/redis/redis.module.ts` un cliente Redis de aceleración con fallo rápido (`enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, `commandTimeout` de 500 ms; research R5) y su prueba `apps/api/src/redis/redis.module.spec.ts` ("Principio V con Redis inaccesible un comando falla en menos de 1 s"); implementar con ese cliente `apps/api/src/modules/auth/infrastructure/redis-session-cache.ts`: marca `sess:{sid}` con TTL de 60 s; ante un error de Redis devuelve "desconocido" sin lanzar
- [x] T033 Escribir `apps/api/src/modules/auth/presentation/guards/jwt-session.guard.spec.ts` y `roles.guard.spec.ts`: "FR-030 sin token o con token inválido responde 401 NO_AUTENTICADO", "FR-016 sesión revocada responde 401", "Principio V si Redis falla consulta PostgreSQL, reescribe la marca y responde sin esperar a Redis", "R2 actualiza last_activity_at como mucho una vez por minuto", "FR-030 rol no permitido responde 403 ACCESO_DENEGADO", "FR-030 una ruta sin @Publico ni @Roles se deniega por defecto"
- [x] T034 Implementar `apps/api/src/modules/auth/presentation/decorators/{publico,roles,usuario-actual}.decorator.ts` y los guards globales `apps/api/src/modules/auth/presentation/guards/jwt-session.guard.ts` y `roles.guard.ts` (`APP_GUARD`, denegación por defecto) y marcar `apps/api/src/health/health.controller.ts` como `@Publico` en la misma tarea, para que `test/app.e2e-spec.ts` siga en verde (hace pasar T033)
- [x] T035 Crear `apps/api/src/modules/auth/auth.module.ts` con los adaptadores de T030–T032 y los guards; registrarlo en `apps/api/src/app.module.ts`

### 2.6 Adaptador de correo (`notifications`)

- [x] T036 [P] Escribir `apps/api/src/modules/notifications/infrastructure/brevo-email-sender.spec.ts` ("R7 envía POST /v3/smtp/email con la cabecera api-key y el remitente configurado", "R7 una respuesta no 2xx lanza un error reintentable"), `console-email-sender.spec.ts` ("R7 en pruebas guarda el correo en memoria para leer el enlace") y `apps/api/src/modules/notifications/application/encolar-correo.spec.ts` ("Principio X si el encolado falla o tarda más de 2 s devuelve NO_ENCOLADO sin lanzar")
- [x] T037 Implementar el puerto `apps/api/src/modules/notifications/application/email-sender.port.ts`, `apps/api/src/modules/notifications/application/encolar-correo.ts` (tiempo límite de 2 s al encolar) y las plantillas `apps/api/src/modules/notifications/application/plantillas/{activacion,recuperacion}.ts` (HTML y texto; enlaces `${APP_WEB_URL}/activar#t=…` y `/restablecer#t=…`)
- [x] T038 Implementar `apps/api/src/modules/notifications/infrastructure/console-email-sender.ts`, `brevo-email-sender.ts` (con `fetch`) y `bullmq-correo.queue.ts` con su worker (5 reintentos con espera exponencial desde 30 s, `removeOnComplete: true`, `removeOnFail: { age: 86400 }`, `drainDelay` alto) (hace pasar T036)
- [x] T039 Crear `apps/api/src/modules/notifications/notifications.module.ts` (elige el adaptador por `EMAIL_PROVIDER`), registrarlo en `apps/api/src/app.module.ts`, y escribir `apps/api/test/correo.e2e-spec.ts`: "R7 un correo encolado llega al adaptador de consola", "Principio X sin Redis el encolado devuelve NO_ENCOLADO en menos de 3 s"; añadir a `test/setup/test-app.ts` el helper `esperarCorreo(para)`

**Punto de control**: `pnpm lint`, `pnpm build`, `pnpm test` y `pnpm --filter api test:e2e` en verde. La migración se aplica sobre una BD vacía; `UPDATE audit_log` falla; `GET /health` sigue respondiendo y `GET /api/docs` muestra Swagger; cualquier ruta nueva sin decorador responde 401 o 403. **Revisión del usuario** (esquema, migración, guards).

---

## Phase 3: Historia 1 — Registro e inicio de sesión de un cliente (P1) 🎯 MVP

**Objetivo**: un visitante se registra como cliente, queda con la sesión iniciada y puede volver a entrar;
bloqueo por fallos, límites por IP y mensajes que no revelan emails.

**Prueba independiente**: `POST /api/v1/auth/register` y luego `POST /api/v1/auth/login` con el email en
mayúsculas; ambos devuelven access token de rol `CLIENTE` y la cookie `__Secure-mr_rt`.

### Pruebas (antes del código)

- [x] T040 [P] [US1] Escribir `apps/api/src/modules/auth/domain/politica-bloqueo.spec.ts`: "FR-010 bloquea el email tras 5 fallos seguidos durante 15 min", "FR-010 un login correcto reinicia el contador", "FR-010 los valores salen de la configuración"
- [x] T041 [P] [US1] Escribir `apps/api/src/modules/auth/infrastructure/argon2-password-hasher.spec.ts`: "FR-039 genera un hash argon2id en formato PHC con los parámetros configurados", "FR-039 verifica y rechaza contraseñas", "R4 limita a 4 cálculos simultáneos", "FR-009 verificar contra el hash ficticio tarda lo mismo que contra uno real"
- [x] T042 [P] [US1] Escribir `apps/api/src/modules/auth/application/registrar.spec.ts`: "FR-004 crea un CLIENTE ACTIVA con created_via AUTORREGISTRO", "FR-006 ignora el rol enviado", "FR-007 devuelve una sesión nueva", "FR-003 rechaza un email en uso con EMAIL_EN_USO", "RB-12 audita REGISTRO dentro de la misma transacción"
- [x] T043 [P] [US1] Escribir `apps/api/src/modules/auth/application/iniciar-sesion.spec.ts`: "FR-009 email inexistente y contraseña incorrecta producen el mismo error CREDENCIALES_INVALIDAS y verifican contra el hash ficticio", "FR-010 bloqueado rechaza aunque la contraseña sea correcta", "FR-012 cuenta SUSPENDIDA rechaza solo con contraseña correcta; con incorrecta responde como credenciales", "FR-021a cuenta PENDIENTE responde como credenciales y suma al bloqueo", "RB-12 audita LOGIN_OK y LOGIN_FALLIDO con causa, email intentado y sin actor si no existe", "R5 solo los fallos con causa CREDENCIALES o PENDIENTE suman al contador", "FR-015 fija la inactividad de la sesión según el rol"
- [x] T044 [P] [US1] Escribir `apps/api/test/auth-register.e2e-spec.ts`: "FR-004 FR-007 registro 201 con accessToken y cookie __Secure-mr_rt HttpOnly, SameSite=Lax, Path=/api/v1/auth", "FR-003 Ana@Mail.com y ana@mail.com chocan con 409 EMAIL_EN_USO", "FR-005 FR-041 400 VALIDACION indicando el campo (contraseña de 7, email y teléfono inválidos)", "FR-006 un rol ADMIN enviado crea un CLIENTE", "FR-011 el sexto registro en una hora desde la misma IP responde 429 con Retry-After", "SC-008 la contraseña no aparece en users, audit_log ni en los logs capturados"
- [x] T045 [P] [US1] Escribir `apps/api/test/auth-register-concurrencia.e2e-spec.ts`: "FR-003 10 registros simultáneos con variantes del mismo email crean exactamente una cuenta y el resto recibe EMAIL_EN_USO"
- [x] T046 [P] [US1] Escribir `apps/api/test/auth-login.e2e-spec.ts`: "FR-008 login con el email en cualquier combinación de mayúsculas", "FR-009 SC-006 mismo cuerpo y estado (401 CREDENCIALES_INVALIDAS) para email inexistente y contraseña incorrecta, con tiempos similares según el criterio de research R4", "FR-010 el sexto intento tras 5 fallos se rechaza con 429 CUENTA_BLOQUEADA_TEMPORALMENTE y Retry-After aunque la contraseña sea correcta, y se admite al avanzar el reloj 15 min", "FR-012 una cuenta suspendida con contraseña correcta recibe 403 CUENTA_SUSPENDIDA", "FR-010 se bloquea igual un email no registrado", "FR-011 el intento 21 en 15 min desde la misma IP responde 429 DEMASIADAS_PETICIONES", "Principio V R5 sin Redis el bloqueo por email se mantiene usando audit_log y cada petición responde en menos de 1 s", "Principio V R5 sin Redis el límite por IP se desactiva y el login funciona"

### Implementación

- [x] T047 [US1] Implementar `apps/api/src/modules/auth/domain/politica-bloqueo.ts` (hace pasar T040)
- [x] T048 [P] [US1] Implementar `apps/api/src/modules/auth/infrastructure/argon2-password-hasher.ts` con semáforo de 4 y hash ficticio precalculado al arrancar (hace pasar T041)
- [x] T049 [P] [US1] Implementar `apps/api/src/modules/auth/infrastructure/redis-contador-fallos.ts` (script Lua `INCR` + `PEXPIRE`, claves `auth:fail:{sha256(email)}` y `auth:lock:{sha256(email)}`; `reiniciar(email)` para login correcto, restablecimiento y activación; ante un error de Redis usa `contarFallosRecientes` del módulo `audit`, research R5)
- [x] T050 [P] [US1] Implementar `apps/api/src/modules/auth/infrastructure/redis-limite-ip.ts` (ventana fija `rl:{accion}:{ip}`; desactivado si Redis falla) y `apps/api/src/modules/auth/presentation/guards/limite-ip.guard.ts` con el decorador `@LimitePorIp(accion)` (429 + `Retry-After`)
- [x] T051 [US1] Implementar `apps/api/src/modules/auth/application/abrir-sesion.ts` (crea sesión y refresh token, firma el access token, escribe la marca `sess:{sid}`), reutilizable por registro, login, activación
- [x] T052 [US1] Implementar `apps/api/src/modules/auth/application/registrar.use-case.ts` (hace pasar T042)
- [x] T053 [US1] Implementar `apps/api/src/modules/auth/application/iniciar-sesion.use-case.ts` (hace pasar T043)
- [x] T054 [US1] Implementar `apps/api/src/modules/auth/presentation/cookies.ts` (`__Secure-mr_rt`, `Max-Age` hasta el vencimiento absoluto, `COOKIE_SECURE`) y `apps/api/src/modules/auth/presentation/auth.controller.ts` con `POST /auth/register` y `POST /auth/login` (`@Publico`, `@LimitePorIp`, `ZodValidationPipe`, decoradores Swagger según `contracts/openapi.yaml`) (hace pasar T044–T046)

**Punto de control**: T040–T046 en verde. Con `curl`: registro → 201 con cookie; login con el email en
mayúsculas → 200; 5 fallos + contraseña correcta → 429 `CUENTA_BLOQUEADA_TEMPORALMENTE`; `audit_log` tiene `REGISTRO`,
`LOGIN_OK` y `LOGIN_FALLIDO` con IP. **Revisión del usuario.**

---

## Phase 4: Historia 2 — Permisos por rol verificados en el servidor (P1)

**Objetivo**: cada endpoint declara sus roles; 401 sin sesión, 403 con rol no permitido, sin efectos y
auditado. Se entrega con los primeros endpoints de admin de solo lectura (listar y ver usuarios, FR-025).

**Prueba independiente**: con un token de cliente, `GET /api/v1/users` responde 403 `ACCESO_DENEGADO` y
queda un `ACCESO_DENEGADO` en `audit_log`; con un token de admin responde 200.

### Pruebas (antes del código)

- [x] T055 [P] [US2] Crear `apps/api/test/setup/fixtures.ts` (crea usuarios de cada rol y estado directamente con los repositorios y devuelve su access token) y `apps/api/test/permisos/matriz.ts` con la tabla `{ metodo, ruta, rolesPermitidos }`; esta fase añade las filas de `GET /users` y `GET /users/{id}`
- [x] T056 [US2] Escribir `apps/api/test/permisos.e2e-spec.ts`, parametrizado sobre `matriz.ts`: "SC-003 FR-030 {rol} recibe 403 en {metodo} {ruta} y el sistema no cambia", "FR-030 sin sesión recibe 401 NO_AUTENTICADO en {metodo} {ruta}", "FR-030 un rol permitido no recibe 401 ni 403", "FR-032 cada 403 crea un ACCESO_DENEGADO con metodo, ruta y rolesPermitidos", "FR-032 si falla la auditoría del 403 la respuesta sigue siendo 403", "FR-032 un 403 que no viene del guard de roles (CUENTA_SUSPENDIDA en el login) no genera ACCESO_DENEGADO"
- [x] T057 [P] [US2] Escribir `apps/api/test/rutas-declaradas.e2e-spec.ts`: "FR-030 toda ruta registrada declara @Publico o @Roles" (recorre los controladores con `DiscoveryService` y `Reflector`), "VII toda ruta publicada existe en contracts/openapi.yaml"
- [x] T058 [P] [US2] Escribir `apps/api/src/modules/auth/application/listar-usuarios.spec.ts`: "FR-025 filtra por texto en nombre o email sin distinguir mayúsculas, por rol y por estado, paginado", "FR-025 nunca devuelve password_hash", "FR-026 el detalle incluye el historial de suspensiones y reactivaciones (vacío si no hay)"

### Implementación

- [x] T059 [US2] Implementar `apps/api/src/modules/auth/presentation/filters/acceso-denegado.filter.ts` (filtro global que audita fuera de transacción solo las excepciones con código `ACCESO_DENEGADO` que lanza `RolesGuard`, y registra en log un fallo de auditoría sin cambiar la respuesta; data-model, `audit_log`) (hace pasar T056 en su parte de auditoría)
- [x] T060 [US2] Implementar `apps/api/src/modules/auth/application/listar-usuarios.use-case.ts`, `ver-usuario.use-case.ts` (devuelve `UsuarioDetalle` con `historialEstado`) y `apps/api/src/modules/auth/infrastructure/drizzle-account-status-log.repository.ts` con `listarPorUsuario` (hace pasar T058)
- [x] T061 [US2] Implementar `apps/api/src/modules/auth/presentation/users.controller.ts` con `GET /users` y `GET /users/:id` (`@Roles(ADMIN)`, Swagger) (hace pasar T056 y T057)

**Punto de control**: matriz de permisos en verde para las rutas existentes; ninguna ruta sin declarar
(T057). Escenario 7 del quickstart con `curl`. **Revisión del usuario.**

---

## Phase 5: Historia 3 — Auditoría de acciones críticas (P1)

**Objetivo**: garantías transversales de RB-12: datos completos por acción, atomicidad, IP real, ausencia de
secretos en auditoría y logs.

**Prueba independiente**: registro, login fallido y un 403 dejan tres registros completos; `UPDATE` y
`DELETE` sobre `audit_log` fallan desde la conexión de la aplicación.

### Pruebas (antes del código)

- [x] T062 [P] [US3] Escribir `apps/api/src/modules/audit/domain/detalles-por-accion.spec.ts`: "FR-035 cada AccionAuditoria valida la forma de sus details (motivo, rolAnterior/rolNuevo, cambios antes/después, causa, email intentado, metodo/ruta)", "FR-037 una clave de secreto en details se rechaza"
- [x] T063 [P] [US3] Escribir `apps/api/test/auditoria.e2e-spec.ts`: "FR-035 SC-004 REGISTRO, LOGIN_OK, LOGIN_FALLIDO y ACCESO_DENEGADO tienen actor, actor_role, acción, occurred_at, entity_type, entity_id, ip, result y request_id", "H3-2 un login fallido con email no registrado guarda el email y la IP sin actor", "FR-038 si la auditoría falla dentro de la transacción el registro de usuario se revierte" (sobrescribe `AuditRecorder` para que falle), "R3 con x-origin-secret válido se guarda x-real-ip; sin él se ignora", "H3-3 FR-036 inmutabilidad: ya cubierta por T018 (esquema.e2e-spec.ts), no se repite", "FR-037 SC-008 ni audit_log ni los logs capturados contienen las contraseñas, refresh tokens ni cabeceras Authorization usadas en la prueba"

### Implementación

- [x] T064 [US3] Implementar `apps/api/src/modules/audit/domain/detalles-por-accion.ts` (esquema zod por acción) y validarlo en `AuditRecorder.registrar` (hace pasar T062)
- [x] T065 [US3] Ampliar `apps/api/src/common/redact.ts` y aplicarlo al logger de NestJS y a un middleware de log de peticiones con `request_id` (claves `password`, `token`, `refreshToken`, `cookie`, `authorization`, `set-cookie`)
- [x] T066 [US3] Revisar que `registrar`, `iniciar-sesion` y `acceso-denegado.filter` pasan `ip` (de `client-ip.ts`), `requestId` y `actor_role` a cada entrada; corregir lo que falte hasta que T063 pase

**Punto de control**: T062–T063 en verde; escenarios 16 y 17 del quickstart sobre la BD de Docker.
**Revisión del usuario.**

---

## Phase 6: Historia 4 — Cierre y expiración de la sesión (P1)

**Objetivo**: logout de la sesión actual, renovación con refresh rotativo, expiración por inactividad según
rol y máximo absoluto de 30 días, y revocación de todas las sesiones de un usuario (FR-016) para las fases
siguientes.

**Prueba independiente**: login en dos "dispositivos", logout en uno → su access token y su cookie dejan de
servir y el otro sigue; con el reloj avanzado más allá de la inactividad, el refresh responde 401.

### Pruebas (antes del código)

- [x] T067 [P] [US4] Escribir `apps/api/src/modules/auth/application/refrescar-sesion.spec.ts`: "FR-015 el refresh renueva last_activity_at y rota el token sin extender absolute_expires_at", "FR-015 rechaza el refresh si venció la inactividad o los 30 días", "R2 reutilizar un refresh rotado hace más de 20 s revoca la sesión (REUSO_REFRESH), responde SESION_INVALIDA y audita REFRESH_REUSO_DETECTADO", "R2 dentro del margen de 20 s responde REFRESH_ROTADO sin revocar"
- [x] T068 [P] [US4] Escribir `apps/api/src/modules/auth/application/cerrar-sesion.spec.ts` y `revocar-sesiones.spec.ts`: "FR-013 logout revoca solo la sesión actual con LOGOUT y audita LOGOUT", "FR-014 las demás sesiones siguen", "FR-016 revocar todas las sesiones borra sus marcas sess:{sid} y registra el motivo"
- [x] T069 [P] [US4] Escribir `apps/api/test/auth-sesion.e2e-spec.ts`: "FR-013 H4-1 tras el logout el mismo access token recibe 401 y la cookie ya no refresca", "FR-014 H4-4 la sesión del otro dispositivo sigue activa", "FR-015 H4-2 un admin inactivo 31 min y un cliente inactivo 7 días + 1 min deben volver a iniciar sesión", "FR-015 H4-3 un cliente que refresca cada día sigue activo tras 7 días", "FR-015 a los 30 días se exige login aunque haya actividad", "R3 refresh y logout exigen Origin = APP_WEB_URL (403 ORIGEN_NO_PERMITIDO)", "FR-013 logout es idempotente: con cookie o con Bearer revoca la sesión y sin ninguno responde 204", "FR-011 la petición 121 de refresh en 15 min desde la misma IP responde 429", "FR-011 la petición 61 de logout en 15 min desde la misma IP responde 429", "Principio V sin Redis el guard valida contra PostgreSQL y el logout es efectivo"
- [x] T070 [P] [US4] Escribir `apps/api/test/auth-refresh-concurrencia.e2e-spec.ts`: "R2 dos refresh simultáneos con el mismo token: uno 200, el otro 401 REFRESH_ROTADO, y la sesión no se revoca"

### Implementación

- [x] T071 [US4] Implementar `apps/api/src/modules/auth/application/revocar-sesiones.service.ts` (una o todas las sesiones de un usuario, con motivo, en la transacción recibida; borra las marcas Redis después del commit) (hace pasar parte de T068)
- [x] T072 [US4] Implementar `apps/api/src/modules/auth/application/refrescar-sesion.use-case.ts` (`UPDATE ... SET rotated_at = now() WHERE id = $1 AND rotated_at IS NULL` + `INSERT` en la misma transacción) y `cerrar-sesion.use-case.ts` (hace pasar T067 y T068)
- [x] T073 [US4] Implementar `apps/api/src/modules/auth/presentation/guards/mismo-origen.guard.ts` y añadir a `apps/api/src/modules/auth/presentation/auth.controller.ts` `POST /auth/refresh` (`@Publico`, cookie, `@LimitePorIp('refresh')`) y `POST /auth/logout` (`@Publico`, `@LimitePorIp('logout')`; revoca la sesión de la cookie o del `sid` del Bearer si lo hay, borra la cookie y responde siempre 204, según el contrato). `/auth/logout` no va en la matriz de permisos (hace pasar T069 y T070)

**Punto de control**: T067–T070 en verde; escenarios 5 y 6 del quickstart por API. Con esto el bloque P1
(H1–H4) está completo. **Revisión del usuario.**

---

## Phase 7: Historia 5 — Alta de usuarios por el admin y admin inicial (P2)

**Objetivo**: script semilla del primer admin; alta de comerciantes, repartidores y admins con enlace de
activación; reenvío, corrección de datos y cambio de rol.

**Prueba independiente**: ejecutar `db:seed-admin` en una BD vacía, entrar como admin, crear un comerciante,
leer el enlace en la consola, activar la cuenta y comprobar que el comerciante entra con su rol.

### Pruebas (antes del código)

- [x] T074 [P] [US5] Escribir `apps/api/src/modules/auth/domain/politica-rol.spec.ts` y `politica-correccion.spec.ts`: "FR-024 el rol solo cambia entre COMERCIANTE, REPARTIDOR y ADMIN", "FR-024 nunca desde ni hacia CLIENTE", "FR-024 un admin no cambia su propio rol", "FR-025a el email solo se corrige en PENDIENTE_ACTIVACION; nombre y teléfono en cualquier estado"
- [x] T075 [P] [US5] Escribir `apps/api/src/modules/auth/application/crear-usuario.spec.ts` y `activar-cuenta.spec.ts`: "FR-021 crea la cuenta PENDIENTE sin contraseña, emite un enlace de 72 h y lo encola después del commit", "FR-022 rechaza el rol CLIENTE", "FR-003 rechaza un email en uso", "Principio X si el correo no se encola el alta se completa y se audita con correo NO_ENCOLADO", "FR-020 el token se guarda solo como SHA-256", "FR-021 activar consume el enlace, define la contraseña, pasa a ACTIVA y abre sesión", "RB-12 audita USUARIO_CREADO, ACTIVACION_ENVIADA y CUENTA_ACTIVADA"
- [x] T076 [P] [US5] Escribir `apps/api/src/modules/auth/application/reenviar-activacion.spec.ts`, `corregir-usuario.spec.ts` y `cambiar-rol.spec.ts`: "FR-021a reenviar invalida el enlace anterior, solo vale en PENDIENTE y audita ACTIVACION_REENVIADA", "FR-025a corregir el email invalida el enlace y envía uno nuevo al email corregido; el anterior queda libre", "FR-025a audita USUARIO_CORREGIDO con antes y después", "FR-024 FR-016 cambiar el rol revoca todas las sesiones (CAMBIO_ROL) y audita ROL_CAMBIADO con rolAnterior y rolNuevo"
- [x] T077 [P] [US5] Escribir `apps/api/test/users-admin.e2e-spec.ts`: "FR-021 H5-3 POST /users crea PENDIENTE_ACTIVACION y el correo llega con /activar#t=", "FR-022 H5-4 rol CLIENTE o email en uso se rechazan", "FR-021 un campo password enviado en POST /users se rechaza con 400 VALIDACION y la cuenta no se crea", "FR-025a H5-10 corregir el email de un pendiente envía un enlace nuevo y el viejo deja de servir", "FR-025a H5-11 corregir el email de una cuenta activa responde EMAIL_NO_EDITABLE; nombre y teléfono sí cambian", "FR-024 H5-8 cambiar el rol aplica, cierra las sesiones del usuario (su token recibe 401) y audita", "FR-024 H5-9 cambiar el rol de un cliente o a cliente se rechaza", "FR-024 un admin no puede cambiar su propio rol (OPERACION_NO_PERMITIDA)"
- [x] T078 [P] [US5] Escribir `apps/api/test/auth-activate.e2e-spec.ts`: "FR-021 H5-6 el enlace válido activa la cuenta, abre sesión y no se puede reutilizar", "FR-021a H5-7 un enlace usado, caducado (reloj + 72 h) o reemplazado por un reenvío se rechaza con TOKEN_INVALIDO", "FR-021a una cuenta pendiente no puede iniciar sesión", "FR-011 el intento 11 de activación en una hora desde la misma IP responde 429"
- [x] T079 [P] [US5] Escribir `apps/api/test/seed-admin.e2e-spec.ts`: "FR-023 H5-1 en una BD vacía crea un admin ACTIVA con created_via SEED que puede iniciar sesión", "FR-023 H5-2 ejecutarlo otra vez no duplica ni cambia la contraseña", "FR-023 audita USUARIO_CREADO con details.via seed", "SC-008 la salida del script no contiene la contraseña", "FR-023 H5-5 no existe ninguna ruta pública que cree un admin"
- [x] T080 [US5] Añadir a `apps/api/test/permisos/matriz.ts` las filas de `POST /users`, `PATCH /users/{id}`, `PUT /users/{id}/role` y `POST /users/{id}/activation-link` (solo ADMIN)

### Implementación

- [x] T081 [US5] Implementar `apps/api/src/modules/auth/domain/politica-rol.ts` y `politica-correccion.ts` (hace pasar T074)
- [x] T082 [US5] Implementar `apps/api/src/modules/auth/infrastructure/drizzle-tokens-un-uso.repository.ts`: `emitir` (invalida el vigente e inserta el nuevo en la misma transacción) y `consumir` (`UPDATE ... SET used_at = :ahora WHERE token_hash = $1 AND used_at IS NULL AND invalidated_at IS NULL AND expires_at > :ahora RETURNING user_id`, con `:ahora` del puerto `Reloj`; research R4)
- [x] T083 [US5] Implementar `apps/api/src/modules/auth/application/crear-usuario.use-case.ts` y `activar-cuenta.use-case.ts` (hace pasar T075)
- [x] T084 [US5] Implementar `apps/api/src/modules/auth/application/reenviar-activacion.use-case.ts`, `corregir-usuario.use-case.ts` y `cambiar-rol.use-case.ts` (hace pasar T076)
- [x] T085 [US5] Añadir `POST /users`, `PATCH /users/:id`, `PUT /users/:id/role` y `POST /users/:id/activation-link` a `apps/api/src/modules/auth/presentation/users.controller.ts`, y `POST /auth/activate` (`@Publico`, `@LimitePorIp('activacion')`) a `auth.controller.ts` (hace pasar T077, T078 y T080)
- [x] T086 [US5] Implementar `apps/api/src/scripts/seed-admin.ts` (contexto de aplicación NestJS sin HTTP; lee `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PHONE`, `SEED_ADMIN_PASSWORD`; `INSERT ... ON CONFLICT (email) DO NOTHING`; no imprime la contraseña) y el script `db:seed-admin` en `apps/api/package.json` (hace pasar T079)

**Punto de control**: T074–T080 en verde; escenarios 8, 9, 10 y 12 (parte de rol) del quickstart por API
con el correo en la consola. **Revisión del usuario** (permisos y máquina de estados).

---

## Phase 8: Historia 6 — Suspensión y reactivación de cuentas (P2)

**Objetivo**: el admin suspende y reactiva con motivo; la suspensión corta las sesiones al instante e
invalida los enlaces pendientes.

**Prueba independiente**: con un repartidor con sesión abierta, suspenderlo → su siguiente petición recibe
401 y su login responde `CUENTA_SUSPENDIDA`; reactivarlo → vuelve a entrar con su contraseña.

### Pruebas (antes del código)

- [x] T087 [P] [US6] Escribir `apps/api/src/modules/auth/application/suspender.spec.ts` y `reactivar.spec.ts`: "FR-026 exige un motivo de 5 a 500 caracteres", "FR-026 un admin no puede suspenderse a sí mismo", "FR-027 suspender revoca todas las sesiones (SUSPENSION) e invalida los enlaces de activación y recuperación pendientes", "VIII reactivar devuelve a ACTIVA si tiene contraseña y a PENDIENTE_ACTIVACION si no", "RB-12 audita CUENTA_SUSPENDIDA y CUENTA_REACTIVADA con el motivo y registra account_status_log"
- [x] T088 [P] [US6] Escribir `apps/api/test/users-suspension.e2e-spec.ts`: "FR-016 SC-005 H6-1 tras la suspensión la siguiente petición del usuario recibe 401", "FR-012 H6-2 un suspendido con la contraseña correcta recibe CUENTA_SUSPENDIDA; con una incorrecta, CREDENCIALES_INVALIDAS", "FR-026 H6-3 sin motivo responde 400", "FR-026 H6-4 suspenderse a sí mismo responde OPERACION_NO_PERMITIDA", "H6-5 reactivar con motivo permite iniciar sesión con la contraseña de siempre", "un admin puede suspender a otro admin", "FR-027 el enlace de activación de una cuenta pendiente suspendida deja de servir", "VIII suspender una cuenta ya suspendida responde TRANSICION_INVALIDA"
- [x] T089 [US6] Añadir a `apps/api/test/permisos/matriz.ts` las filas de `POST /users/{id}/suspension` y `POST /users/{id}/reactivation` (solo ADMIN)

### Implementación

- [x] T090 [US6] Añadir `registrar(entrada, tx)` a `apps/api/src/modules/auth/infrastructure/drizzle-account-status-log.repository.ts` (creado en T060)
- [x] T091 [US6] Implementar `apps/api/src/modules/auth/application/suspender.use-case.ts` y `reactivar.use-case.ts` (usan `revocar-sesiones.service.ts` y `tokens-un-uso.repository.ts`) (hace pasar T087)
- [x] T092 [US6] Añadir `POST /users/:id/suspension` y `POST /users/:id/reactivation` a `apps/api/src/modules/auth/presentation/users.controller.ts` (hace pasar T088 y T089)

**Punto de control**: T087–T089 en verde; escenarios 11 y 12 del quickstart por API. **Revisión del
usuario.**

### Corrección R11b: cambio de rol sin quedarse sin admins activos (aclaración 2026-11-07)

- [x] T126 [US5] FR-024 / research R11b. **Primero las pruebas, en rojo:** en `apps/api/src/modules/auth/domain/politica-rol.spec.ts`, "FR-024 quitar el rol ADMIN a un admin ACTIVA exige otro admin activo"; en `apps/api/src/modules/auth/application/cambiar-rol.spec.ts`, "FR-024 degradar al último admin activo responde OPERACION_NO_PERMITIDA sin cambiar nada ni auditar" y "FR-024 toma el bloqueo común de R11b antes del bloqueo de la fila y solo cuenta admins si se degrada a un admin ACTIVA"; en `apps/api/test/users-admin.e2e-spec.ts`, "FR-024 H5-12 si los dos únicos admins se degradan mutuamente a la vez, solo se aplica uno y queda un admin activo" y "FR-024 FR-026 si un admin suspende al otro mientras este lo degrada, queda un admin activo". **Después**, en `cambiar-rol.use-case.ts`, tomar `bloquearGestionDeEstados` antes de `buscarPorIdParaActualizar` y validar con `contarAdminsActivos` en la misma transacción (hace pasar las pruebas)

---

## Phase 9: Historia 7 — Recuperación de contraseña (P2)

**Objetivo**: enlace de un solo uso de 30 min, respuesta idéntica exista o no el email, y cierre de todas
las sesiones al restablecer.

**Prueba independiente**: pedir la recuperación para un email registrado y otro no → respuestas idénticas;
usar el enlace → la contraseña cambia, la sesión del otro dispositivo se cierra y el enlace no se reutiliza.

### Pruebas (antes del código)

- [x] T093 [P] [US7] Escribir `apps/api/src/modules/auth/application/solicitar-recuperacion.spec.ts`: "FR-017 la respuesta es la misma para email inexistente, PENDIENTE, SUSPENDIDA y ACTIVA", "FR-018 solo una cuenta ACTIVA recibe un enlace de 30 min", "FR-018 emitir un enlace nuevo invalida el anterior", "Principio X si el correo no se encola la respuesta no cambia", "RB-12 audita RECUPERACION_SOLICITADA sin el token"
- [x] T094 [P] [US7] Escribir `apps/api/src/modules/auth/application/restablecer-contrasena.spec.ts`: "FR-019 cambia la contraseña, consume el enlace, revoca todas las sesiones (RESTABLECIMIENTO) y levanta el bloqueo de FR-010", "RB-12 audita RECUPERACION_USADA"
- [x] T095 [P] [US7] Escribir `apps/api/test/auth-password-reset.e2e-spec.ts`: "FR-017 SC-006 H7-1 mismo cuerpo, estado (202) y tiempo similar (criterio de research R4) para emails registrados y no registrados", "FR-018 H7-2 solo el email registrado recibe el correo con /restablecer#t=", "FR-019 H7-3 el enlace cambia la contraseña y cierra la sesión abierta en otro dispositivo", "FR-018 H7-4 un enlace usado o con más de 30 min se rechaza con TOKEN_INVALIDO", "FR-018 H7-5 de dos enlaces seguidos solo vale el último", "FR-017 H7-6 una cuenta suspendida no recibe enlace", "FR-027 suspender invalida un enlace de recuperación pendiente", "FR-019 restablecer levanta el bloqueo por intentos fallidos", "FR-019 Principio V sin Redis el restablecimiento también levanta el bloqueo (respaldo con audit_log)", "FR-011 la sexta solicitud en una hora desde la misma IP responde 429"

### Implementación

- [x] T096 [US7] Implementar `apps/api/src/modules/auth/application/solicitar-recuperacion.use-case.ts` (trabajo de duración similar en todos los casos) y `restablecer-contrasena.use-case.ts` (hace pasar T093 y T094)
- [x] T097 [US7] Añadir `POST /auth/password/forgot` y `POST /auth/password/reset` (`@Publico`, `@LimitePorIp`) a `apps/api/src/modules/auth/presentation/auth.controller.ts` (hace pasar T095)

### Corrección R4: `forgot` asíncrono vía BullMQ (decisión 2026-11-08, principio VI)

- [x] T127 [US7] FR-017 / FR-018 / research R4. **Primero las pruebas, en rojo:** en `apps/api/src/modules/auth/application/solicitar-recuperacion.spec.ts`, "FR-017 solicitar encola siempre un trabajo con solo el email, exista o no la cuenta", "FR-017 si el encolado falla responde SERVICIO_NO_DISPONIBLE sin el email en el log" y "Principio VI la solicitud no deja trabajo en el proceso"; en `procesar-recuperacion.spec.ts`, el worker (cuenta inexistente, PENDIENTE y SUSPENDIDA no emiten ni envían; ACTIVA emite el SHA-256, envía por `EncolarCorreo` y audita sin token; si el correo no se encola el trabajo falla para reintentarse); en `bullmq-recuperacion.queue.spec.ts`, las opciones del trabajo (5 intentos con espera exponencial, `removeOnComplete` 1 h, `removeOnFail` 24 h); en `apps/api/test/auth-password-reset.e2e-spec.ts`, "FR-017 202 idéntico para email existente e inexistente y el correo llega vía worker", "FR-017 el trabajo encolado lleva solo email, ip y requestId y la auditoría guarda esa IP", "FR-011 con el límite por IP agotado no se encola nada" y "Principio V sin Redis responde 503 SERVICIO_NO_DISPONIBLE igual para todos". **Después:** puerto `ColaRecuperacion`, `ProcesarRecuperacionUseCase` (trabajo del worker), `BullmqColaRecuperacion` (cola `recuperacion` y su worker), `SolicitarRecuperacionUseCase` solo encola, código `SERVICIO_NO_DISPONIBLE` (503) en `@mercado/shared`, y se elimina el trabajo en memoria y `beforeApplicationShutdown`. Actualizar `contracts/openapi.yaml` y el quickstart

### Buzón local de correos (decisión 2026-11-08, FR-042)

- [x] T128 [US5] [US7] FR-042 / research R7. **Primero la prueba, en rojo:** en `apps/api/src/modules/notifications/infrastructure/buzon-local-correos.spec.ts`, "FR-042 con console y development guarda el correo completo en <fecha>-<tipo>.txt", "FR-042 no escribe nada con NODE_ENV test, production ni otro proveedor" y "FR-042 el tipo no puede salirse de la carpeta". **Después:** `BuzonLocalCorreos`, `tipo` en las plantillas y `ConsoleEmailSender` con buzón; `apps/api/.correos/` en `.gitignore`; actualizar el quickstart (escenario 8)

**Punto de control**: T093–T095 y T127 en verde; escenarios 13 y 14 del quickstart por API. **Revisión del
usuario.**

---

## Phase 10: Historia 8 — Perfil y cambio de contraseña (P3)

**Objetivo**: ver y editar nombre y teléfono; cambiar la contraseña indicando la actual.

**Prueba independiente**: `PATCH /me` y `GET /me` conservan los cambios; `POST /me/password` hace que la
contraseña anterior deje de servir y cierra las otras sesiones.

### Pruebas (antes del código)

- [x] T098 [P] [US8] Escribir `apps/api/src/modules/auth/application/editar-perfil.spec.ts` y `cambiar-contrasena.spec.ts`: "FR-028 edita nombre y teléfono con las validaciones de FR-005", "FR-028 rechaza email o rol en la entrada (esquema estricto)", "FR-029 mantiene la sesión actual y revoca las demás (CAMBIO_CONTRASENA)", "FR-029 una contraseña actual incorrecta responde CONTRASENA_ACTUAL_INCORRECTA, audita CONTRASENA_CAMBIADA rechazado con causa CONTRASENA_ACTUAL y suma al contador de FR-010", "RB-12 audita CONTRASENA_CAMBIADA"
- [x] T099 [P] [US8] Escribir `apps/api/test/me.e2e-spec.ts`: "FR-028 H8-1 GET /me devuelve nombre, email, teléfono y rol", "FR-028 H8-2 los cambios de nombre y teléfono se conservan", "FR-028 H8-3 enviar email o rol en PATCH /me responde 400 VALIDACION y no cambia nada", "FR-029 H8-4 la contraseña nueva funciona, la anterior no, la sesión actual sigue y la otra recibe 401", "FR-029 H8-5 con la contraseña actual incorrecta responde 400 CONTRASENA_ACTUAL_INCORRECTA y tras 5 fallos tanto /me/password como el login responden 429 CUENTA_BLOQUEADA_TEMPORALMENTE"
- [x] T100 [US8] Añadir a `apps/api/test/permisos/matriz.ts` las filas de `GET /me`, `PATCH /me` y `POST /me/password` (cualquier rol; solo 401 sin sesión)

### Implementación

- [x] T101 [US8] Implementar `apps/api/src/modules/auth/application/ver-perfil.use-case.ts`, `editar-perfil.use-case.ts` y `cambiar-contrasena.use-case.ts` (hace pasar T098)
- [x] T102 [US8] Implementar `apps/api/src/modules/auth/presentation/me.controller.ts` con `GET /me`, `PATCH /me` y `POST /me/password` (hace pasar T099 y T100)

**Punto de control**: T098–T100 en verde; los 18 endpoints del contrato existen. Escenario 15 por API.
**Revisión del usuario.**

---

## Phase 11: Cierre — pantallas móviles, despliegue y evidencia

**Propósito**: interfaz a 360–412 px, contrato completo, carga, despliegue en Render y Vercel, admin
semilla en producción y evidencia.

### 11.1 Verificaciones transversales de la API

- [ ] T103 [P] Ampliar `apps/api/test/rutas-declaradas.e2e-spec.ts` con "VII las rutas publicadas coinciden exactamente con las 18 de contracts/openapi.yaml" y crear `apps/api/test/auditoria-cobertura.e2e-spec.ts`: "SC-004 cada una de las 17 AccionAuditoria aparece en audit_log tras recorrer los flujos de H1–H8 con todos los campos de FR-035" — **Diferida a la convergencia final del 2026-11-28.**
- [ ] T104 [P] Crear `tests/carga/login.js` (k6, 50 usuarios virtuales simultáneos contra `/api/v1/auth/login`, umbral `max < 2000 ms`, porque SC-009 exige que cada login tarde menos de 2 s) para SC-009 y documentar cómo ejecutarlo en `docs/pruebas/` — **Diferida a la convergencia final del 2026-11-28.**

### 11.2 Web: base (leer antes `apps/web/AGENTS.md`)

- [x] T105 Leer en `apps/web/node_modules/next/dist/docs/` las guías de `proxy`, `rewrites`, `headers`, formularios y autenticación de Next.js 16 y anotar en research.md R13 cualquier diferencia con lo planeado
- [x] T106 Añadir el rewrite `/api/:path*` → `${API_ORIGIN}/api/:path*` y la cabecera `Referrer-Policy: no-referrer` para `/restablecer` y `/activar` en `apps/web/next.config.ts`; añadir `x-vercel-enable-rewrite-caching: 0` para `/api/:path*` en `apps/web/vercel.json`; crear `apps/web/.env.example` con `API_ORIGIN` y `ORIGIN_SECRET`
- [x] T107 [P] Crear `apps/web/src/proxy.ts`: añade `x-origin-secret` a las peticiones `/api/*`
- [x] T108 Crear `apps/web/src/lib/auth/api-client.ts` (Bearer, errores `ErrorResponse`, reintento de peticiones idempotentes ante arranque en frío, refresh ante 401), `apps/web/src/lib/auth/auth-provider.tsx` (access token solo en memoria, refresh al montar serializado con `navigator.locks`) y `apps/web/src/lib/auth/use-auth.ts`
- [x] T109 [P] Crear los componentes de formulario móviles en `apps/web/src/components/form/` (campo con error por campo en español, botón con estado de envío que evita el doble toque) usando los esquemas de `@mercado/shared`

### 11.3 Web: pruebas E2E (antes de las pantallas)

- [ ] T110 Instalar `@playwright/test` en la raíz y crear `playwright.config.ts` con los proyectos `movil-360` (360×800) y `movil-412` (412×915) y `webServer` que levanta API y web contra la infraestructura de Docker; añadir el script `test:e2e:web` — **Diferida a la convergencia final del 2026-11-28.**
- [ ] T111 Escribir `tests/e2e/auth.spec.ts`: "FR-040 SC-010 H1 registro e ingreso sin desplazamiento horizontal" (comprueba `scrollWidth <= clientWidth`), "FR-041 los errores de validación se muestran junto al campo", "H4 la sesión sobrevive a la recarga y el access token no está en localStorage", "H7 recuperar y restablecer con el enlace de la consola", "H5 activar la cuenta con el enlace", "H8 editar el perfil y cambiar la contraseña", "FR-033 un cliente no ve el menú de admin y un admin sí", "H5 H6 el admin lista, crea, corrige, cambia el rol y suspende desde /admin/usuarios" — **Diferida a la convergencia final del 2026-11-28.**

### 11.4 Web: pantallas (360–412 px)

- [x] T112 [P] Crear `apps/web/src/app/(publico)/registro/page.tsx` e `apps/web/src/app/(publico)/ingresar/page.tsx`
- [x] T113 [P] Crear `apps/web/src/app/(publico)/recuperar/page.tsx` y `apps/web/src/app/(publico)/restablecer/page.tsx` (lee el token del fragmento `#t=` y lo borra de la URL)
- [x] T114 [P] Crear `apps/web/src/app/(publico)/activar/page.tsx` (lee el token del fragmento)
- [x] T115 [P] Crear `apps/web/src/app/(cuenta)/perfil/page.tsx` con edición de datos, cambio de contraseña y cierre de sesión
- [x] T116 [P] Crear `apps/web/src/app/(admin)/admin/usuarios/page.tsx` (búsqueda por texto, rol y estado), `apps/web/src/app/(admin)/admin/usuarios/nuevo/page.tsx` y `apps/web/src/app/(admin)/admin/usuarios/[id]/page.tsx` (corrección, reenvío, rol, suspensión y reactivación con motivo; fechas del historial en hora de Lima, `America/Lima`)
- [x] T117 Crear la navegación según el rol en `apps/web/src/app/layout.tsx` (o un componente `apps/web/src/components/nav-rol.tsx`) y redirigir a `/ingresar` las rutas de cuenta y admin sin sesión (FR-033; solo ayuda de usabilidad) (hace pasar T111)

### 11.5 Variables de entorno y despliegue

- [x] T118 [P] Añadir a `render.yaml` las variables nuevas con `sync: false` (`APP_WEB_URL`, `ORIGIN_SECRET`, `EMAIL_PROVIDER`, `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `COOKIE_SECURE`) y los `AUTH_*`/`ARGON2_*` que difieran de los valores por defecto; actualizar `docs/despliegue.md` con la tabla de variables de Render y Vercel y el procedimiento de la semilla
- [x] T119 Crear la cuenta de Brevo, comprobar los límites reales del plan gratuito y el remitente, y anotarlo en research.md R7
- [x] T120 Cargar las variables en Render (incluido un `ORIGIN_SECRET` nuevo de ≥ 32 caracteres) y en Vercel (`API_ORIGIN`, `ORIGIN_SECRET` en Production y Preview), sin copiarlas en ningún archivo del repositorio
- [x] T121 Con CI en verde (jobs `ci` e `integracion`), fusionar el PR de `001-auth-usuarios` a `main`, aplicar la migración en Supabase con `supabase db push` y comprobar el despliegue de Render (`GET /health/ready`) y de Vercel
- [x] T122 Ejecutar `pnpm --filter api db:seed-admin` contra producción con las variables `SEED_ADMIN_*` definidas solo en esa sesión de PowerShell (contraseña fuerte guardada en un gestor de contraseñas), comprobar que el admin inicia sesión y que una segunda ejecución no cambia nada, y borrar las variables de la sesión

### 11.6 Validación y evidencia

- [ ] T123 Recorrer los escenarios 1–18 de la sección 3 de [quickstart.md](quickstart.md) en local a 360 y 412 px (DevTools y un celular real), cronometrando con una persona que no conozca la app: registro (SC-001, < 2 min), inicio de sesión (SC-002, < 30 s) y recuperación con el correo entregado (SC-007, < 5 min) — **Diferida a la convergencia final del 2026-11-28.**
- [ ] T124 Recorrer la sección 4 de [quickstart.md](quickstart.md) en producción: escenarios 1, 5, 8, 9, 11 y 13 desde Safari en iPhone y Chrome en Android; `Cache-Control: no-store` y `x-vercel-cache` distinto de `HIT`; IP del celular en `audit_log`; repetir en el celular las mediciones de SC-001, SC-002 y SC-007; ejecutar `tests/carga/login.js` contra la instancia del piloto y registrar el resultado de SC-009 (con la limitación de Render Free, riesgo R4) — **Diferida a la convergencia final del 2026-11-28.**
- [ ] T125 Redactar `docs/evidencias/001.md`: resumen, resultados de `pnpm lint`, `pnpm test`, `test:e2e` y Playwright, matriz de permisos, capturas a 360 y 412 px, resultados del quickstart en local y en producción, tiempos de SC-001, SC-002 y SC-007, k6, variables configuradas (solo nombres), riesgos residuales (60 s sin Redis, triggers frente al propietario de la BD, SC-009) y desviaciones respecto a la spec — **Diferida a la convergencia final del 2026-11-28.**

**Punto de control final**: CI en verde en `main`; las 9 pantallas sin desplazamiento horizontal a 360 y 412
px; producción funcionando con el admin semilla; `docs/evidencias/001.md` completo. **Revisión final del
usuario** y paso a `/speckit-converge`.

**Nota de cierre (2026-11-11):** producción verificada y T119–T122 hechas (evidencia en
`docs/evidencias/001.md`). T103, T104, T110, T111, T123, T124 y T125 **se difieren a la convergencia
final del 2026-11-28**.

---

## Dependencias y orden de ejecución

### Fases

- **Fase 1 (configuración)**: sin dependencias.
- **Fase 2 (base común)**: depende de la fase 1 y **bloquea todas las historias**.
- **Fase 3 (H1)**: depende de la fase 2. Crea `abrir-sesion`, el hasher y los límites por IP que usan las
  demás historias.
- **Fase 4 (H2)**: depende de la fase 2; usa los tokens de `fixtures.ts`, así que no necesita H1 para
  probarse, aunque se hace después.
- **Fase 5 (H3)**: depende de H1 y H2 (verifica sus registros de auditoría).
- **Fase 6 (H4)**: depende de H1 (sesiones abiertas por login). Aporta `revocar-sesiones.service.ts`,
  que necesitan H5, H6, H7 y H8.
- **Fases 7–9 (H5, H6, H7)**: dependen de H4. H6 y H7 usan `tokens-un-uso.repository.ts` de H5; H7 es
  independiente de H6 salvo la prueba "FR-027 suspender invalida un enlace de recuperación", que necesita H6.
- **Fase 10 (H8)**: depende de H4 (revocación) y H1 (bloqueo).
- **Fase 11 (cierre)**: depende de todas las historias.

### Dentro de cada fase

- Las pruebas se escriben primero y deben fallar; luego dominio → aplicación → infraestructura →
  presentación.
- Las filas de `apps/api/test/permisos/matriz.ts` se añaden en la fase que crea cada endpoint.

## Oportunidades de paralelismo

- Fase 1: T002, T003 y T005 en paralelo; T004 tras T003.
- Fase 2: T006 y T007; T009 y T011; T015 y T016; T021 y T022; T025, T026 y T027; T030, T031 y T032; T036
  en paralelo con todo el bloque 2.5.
- Historias: todas las pruebas de cada fase marcadas [P] se escriben a la vez.
- Fase 11: T103 y T104; T107 y T109; las pantallas T112–T116; T118 en paralelo con la web.

### Ejemplo: Historia 1

```text
# Pruebas a la vez:
T040 apps/api/src/modules/auth/domain/politica-bloqueo.spec.ts
T041 apps/api/src/modules/auth/infrastructure/argon2-password-hasher.spec.ts
T042 apps/api/src/modules/auth/application/registrar.spec.ts
T043 apps/api/src/modules/auth/application/iniciar-sesion.spec.ts
T044 apps/api/test/auth-register.e2e-spec.ts
T045 apps/api/test/auth-register-concurrencia.e2e-spec.ts
T046 apps/api/test/auth-login.e2e-spec.ts

# Adaptadores a la vez (tras T047):
T048 argon2-password-hasher.ts
T049 redis-contador-fallos.ts
T050 redis-limite-ip.ts + limite-ip.guard.ts
```

### Ejemplo: Fase 11

```text
T112 (publico)/registro + ingresar
T113 (publico)/recuperar + restablecer
T114 (publico)/activar
T115 (cuenta)/perfil
T116 (admin)/admin/usuarios
```

## Estrategia de implementación

### MVP (bloque P1)

1. Fases 1 y 2 → base lista.
2. Fase 3 (H1) → **MVP por API**: un cliente puede registrarse e iniciar sesión. Parar y revisar.
3. Fases 4–6 (H2–H4) → permisos, auditoría y sesión completos: base suficiente para empezar la spec 002.

### Entrega incremental

4. Fases 7–9 (P2) → cuentas del admin, suspensión y recuperación.
5. Fase 10 (P3) → perfil.
6. Fase 11 → pantallas, despliegue, semilla en producción y evidencia.

Cada fase termina con su punto de control y la revisión del usuario antes de continuar.

## Notas

- Commits convencionales con el número de spec, por ejemplo `test(001): FR-010 bloqueo por email` y
  `feat(001): inicio de sesión con bloqueo`.
- Ninguna prueba se debilita, salta ni borra para que pase.
- Si aparece algo no previsto en la spec o el plan, se detiene el trabajo y se propone el cambio primero.
