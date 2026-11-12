# Implementation Plan: Usuarios, autenticación, roles y auditoría base

**Branch**: `001-auth-usuarios` | **Date**: 2026-10-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-auth-usuarios/spec.md`

## Summary

Cuentas con cuatro roles fijos (cliente, comerciante, repartidor, admin) y tres estados (pendiente de
activación, activa, suspendida). Incluye:

- registro de clientes y alta por el admin con enlace de activación;
- inicio y cierre de sesión con bloqueo por intentos fallidos;
- recuperación y cambio de contraseña, perfil;
- permisos por rol verificados en el servidor, y suspensión con efecto inmediato;
- auditoría inmutable (RB-12).

Enfoque técnico (decidido por el usuario; detalle en [research.md](research.md) y
[ADR-008](../../docs/arquitectura/adr/ADR-008-autenticacion-propia-y-sesiones.md)):

- **Autenticación propia en NestJS:** argon2id. Access token JWT de 15 min con `sid` y refresh token
  opaco rotativo con detección de reutilización. Las sesiones viven en PostgreSQL, con una marca de
  aceleración en Redis que el guard consulta en cada petición.
- **Navegador:** cookie `httpOnly` de primera parte gracias al rewrite `/api/*` de Next.js hacia Render.
- **Auditoría:** tabla de solo inserción protegida por triggers y escrita en la misma transacción.
- **Correo:** se envía por cola BullMQ, detrás de un puerto (consola en desarrollo, Brevo en producción).
- **Validación:** esquemas zod compartidos en `@mercado/shared`.

## Technical Context

**Language/Version**: TypeScript 6 (modo estricto) sobre Node.js 24; ESM.

**Primary Dependencies**:

- **API:** NestJS 12, Drizzle ORM 0.45 + postgres.js, ioredis 6, zod 4. Nuevas: `jose` (JWT), `@node-rs/argon2`,
  `bullmq`, `@nestjs/swagger`, `cookie-parser`.
- **Web:** Next.js 16.4 (App Router, `proxy.ts`), React 19.3, Tailwind 4.
- **Compartido:** `@mercado/shared`, al que se añade `zod`.

**Storage**: PostgreSQL 17 (Supabase) como fuente de verdad: 6 tablas nuevas
([data-model.md](data-model.md)). Redis (Upstash) para la marca de sesión, contadores de bloqueo y
límites por IP, y la cola de correo.

**Testing**:

- **Vitest:** unitarias de dominio y aplicación, con nombres `FR-xxx`/`RB-xx`.
- **Vitest + Supertest:** integración contra PostgreSQL 17 y Redis 7 reales en Docker (local) y en
  `services` de GitHub Actions.
- **Playwright:** E2E con perfil móvil de 360 px.

**Target Platform**: API en Render (Linux, plan gratuito en desarrollo); web en Vercel; navegadores
móviles modernos (Safari iOS y Chrome Android como prioridad).

**Project Type**: aplicación web (monorepo pnpm: `apps/api`, `apps/web`, `packages/shared`).

**Performance Goals**:

- Login en menos de 2 s con 50 usuarios simultáneos (SC-009), medido con k6 en la instancia usada para el piloto
  (ver riesgo R4).
- Comprobación de sesión en cada petición en menos de 5 ms con acierto en Redis.

**Constraints**:

- Sin estado en memoria (principio VI).
- Correcto sin Redis (principio V).
- Render Free: 512 MB y ~0,1 CPU, así que argon2 se limita a 4 cálculos simultáneos.
- Cupo de comandos de Upstash.
- 300 correos/día en Brevo Free.
- Sin dominio propio por ahora.

**Scale/Scope**: piloto con decenas de usuarios simultáneos y cientos de cuentas. 18 endpoints, 9
pantallas (5 públicas, perfil y 3 de admin: listado, alta y detalle).

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

Comprobado antes de la fase 0 y otra vez después del diseño (fase 1). No hay violaciones sin justificar.

- [x] **I. SDD:** la spec está aclarada (5 preguntas) y aprobada por el usuario (2026-10-11), y se
      trabaja en la rama `001-auth-usuarios`.
- [x] **II. Monolito modular:**
  - Se usan los módulos existentes `auth`, `audit` y `notifications`, sin módulos nuevos.
  - `domain/` sin NestJS, BD ni Redis.
  - `auth` audita a través del puerto `AuditRecorder`, que el módulo `audit` exporta, pasándole la
    transacción. Nunca escribe en `audit_log` directamente. Ver Complexity Tracking.
- [x] **III. Backend como única puerta:**
  - La web solo llama a `/api/v1`.
  - RLS sin políticas en todas las tablas, para que la clave `anon` de Supabase no pueda leerlas
    (research R10).
- [x] **IV. PostgreSQL fuente de verdad:**
  - Usuarios, sesiones, tokens y auditoría viven en PostgreSQL.
  - Rotación de refresh y consumo de tokens con `UPDATE` condicional.
  - Restricciones `CHECK`/`UNIQUE` como red de seguridad.
  - Migraciones en `supabase/migrations`.
  - El admin inicial se crea con un script versionado e idempotente, no a mano (ver Complexity Tracking).
- [x] **V. Redis solo acelera:** si Redis falla o se vacía:
  - el guard consulta PostgreSQL;
  - el bloqueo por email se calcula con la auditoría;
  - el límite por IP se desactiva (degradación aceptada, R5);
  - el correo no se encola, se registra y se puede reenviar;
  - la solicitud de recuperación responde 503 a todos por igual (Complexity Tracking).
    Riesgo residual: hasta 60 s de sesión revocada aceptada si Redis falla justo al revocar (ADR-008).
- [x] **VI. Backend sin estado:** JWT en cada petición y estado de sesión compartido en PostgreSQL y Redis,
      sin nada en memoria del proceso. El correo va a la cola BullMQ. Ver ADR-008 y Complexity Tracking.
- [x] **VII. Contratos de API:**
  - `/api/v1` con Swagger en `/api/docs` y contrato en [contracts/openapi.yaml](contracts/openapi.yaml).
  - Esquemas zod en `@mercado/shared`.
  - Errores `{ statusCode, code, message, details? }` con catálogo `CodigoError`.
  - Esta spec no incluye ninguna operación de las que exigen `Idempotency-Key` (pedido, pago, entrega).
    El doble registro lo impide `UNIQUE(email)`.
- [x] **VIII. Estados explícitos y auditados:** la máquina de estados de la cuenta está en
      `auth/domain`; las transiciones inválidas responden `TRANSICION_INVALIDA` y todas se auditan.
- [x] **IX. Seguridad por defecto:**
  - Guard de rol en cada endpoint, con 403 y su auditoría.
  - argon2id con los mínimos de OWASP, configurables por entorno; tokens solo como hash; secretos en
    variables de entorno.
  - Límites por IP en autenticación.
  - Esta spec no maneja documentos privados (spec 007).
- [x] **X. Dependencias externas desacopladas:** puerto `EmailSender` con adaptadores de consola y Brevo,
      y envío asíncrono. Un fallo del correo no bloquea ninguna operación.
- [x] **XI. Pruebas:**
  - Unitarias de reglas (nombres FR/RB) e integración de todos los endpoints contra BD y Redis reales.
  - Matriz de permisos 403 por endpoint y rol.
  - Inmutabilidad de la auditoría y respaldo sin Redis.
  - Concurrencia: registro simultáneo con el mismo email y doble refresh. No aplica RB-03/RB-04.
- [x] **XII. Móvil primero:** las 9 pantallas se validan a 360 y 412 px (Playwright y prueba manual en
      celular).

## Project Structure

### Documentation (this feature)

```text
specs/001-auth-usuarios/
├── spec.md
├── plan.md              # Este archivo
├── research.md          # Fase 0: decisiones R1–R13
├── data-model.md        # Fase 1: tablas, enums, máquina de estados
├── quickstart.md        # Fase 1: validación de punta a punta
├── contracts/
│   └── openapi.yaml     # Fase 1: 18 endpoints
├── checklists/
│   └── requirements.md
└── tasks.md             # Fase 2 (/speckit-tasks; no lo crea este comando)
```

### Source Code (repository root)

```text
apps/api/
├── src/
│   ├── main.ts                         # prefijo /api/v1, Swagger, cookie-parser, trust proxy, no-store
│   ├── app.module.ts                   # + AuthModule, AuditModule, NotificationsModule
│   ├── config/env.schema.ts            # + variables de research R2–R7 (con valores por defecto)
│   ├── common/
│   │   ├── http/                       # filtro de errores, CodigoError, request-id, IP del cliente
│   │   └── validation/zod.pipe.ts
│   ├── database/schema/index.ts        # reexporta las tablas de auth y audit
│   ├── modules/
│   │   ├── auth/
│   │   │   ├── domain/                 # Usuario, EstadoCuenta (máquina), Rol, Sesion, políticas
│   │   │   │                           # (inactividad, bloqueo, cambio de rol, corrección de email)
│   │   │   ├── application/            # casos de uso (Registrar, IniciarSesion, Refrescar, CerrarSesion,
│   │   │   │                           # SolicitarRecuperacion, Restablecer, Activar, CrearUsuario,
│   │   │   │                           # CorregirUsuario, CambiarRol, Suspender, Reactivar,
│   │   │   │                           # ReenviarActivacion, VerPerfil, EditarPerfil, CambiarContrasena,
│   │   │   │                           # ListarUsuarios) y puertos (repositorios, hasher, tokens,
│   │   │   │                           # cache de sesión, contador de fallos, límite por IP, reloj)
│   │   │   ├── infrastructure/         # tablas Drizzle, repositorios, @node-rs/argon2, jose, Redis
│   │   │   └── presentation/           # AuthController, MeController, UsersController, guards
│   │   │                               # (JwtSessionGuard, RolesGuard), decorador @Roles, cookies
│   │   ├── audit/
│   │   │   ├── domain/                 # EntradaAuditoria, AccionAuditoria, saneo de detalles
│   │   │   ├── application/            # puerto AuditRecorder, contarFallosRecientes
│   │   │   └── infrastructure/         # tabla audit_log, repositorio
│   │   └── notifications/
│   │       ├── application/            # puerto EmailSender, cola de correo, plantillas
│   │       └── infrastructure/         # ConsoleEmailSender, BrevoEmailSender, worker BullMQ
│   └── scripts/seed-admin.ts           # pnpm --filter api db:seed-admin
├── test/                               # integración (*.e2e-spec.ts): auth, me, users, permisos,
│                                       # auditoría, sin Redis
└── vitest.config.e2e.ts                # + globalSetup que aplica supabase/migrations

apps/web/
├── next.config.ts                      # + rewrite /api/:path* → API_ORIGIN
├── vercel.json                         # + x-vercel-enable-rewrite-caching: 0 en /api/*
└── src/
    ├── proxy.ts                        # añade x-origin-secret a /api/*
    ├── lib/auth/                       # AuthProvider (token en memoria), cliente API, refresh con Web Locks
    └── app/
        ├── (publico)/{registro,ingresar,recuperar,restablecer,activar}/page.tsx
        ├── (cuenta)/perfil/page.tsx
        └── (admin)/admin/usuarios/{page.tsx,nuevo/page.tsx,[id]/page.tsx}

packages/shared/src/
├── auth/                               # esquemas zod, Rol, EstadoCuenta, tipos de respuesta
├── audit/                              # AccionAuditoria
└── errors.ts                           # CodigoError, ErrorResponse

supabase/migrations/                    # <timestamp>_auth_usuarios.sql (+ triggers y RLS a mano)
docker-compose.test.yml                 # postgres:17-alpine + redis:7-alpine para pruebas
.github/workflows/ci.yml                # + job "integracion" con services postgres y redis
tests/e2e/auth.spec.ts                  # Playwright, perfil móvil
render.yaml                             # + variables nuevas (sync: false)
```

**Structure Decision**: se usa la estructura existente del monorepo. Los módulos `auth`, `audit` y
`notifications` siguen las cuatro capas que exige la constitución. Las pantallas van en grupos de rutas
del App Router.

## Fases de implementación (orientativas para `/speckit-tasks`)

1. **Base compartida:**
   - esquemas y enums en `@mercado/shared`;
   - variables de entorno nuevas;
   - prefijo `/api/v1`, filtro de errores, `no-store`, Swagger;
   - Docker de pruebas, `globalSetup` y job de CI.
2. **Datos:** esquema Drizzle de `auth` y `audit`, la migración (triggers y RLS a mano) y el script semilla.
3. **Auditoría:** módulo `audit` con pruebas de inmutabilidad y de saneo de secretos.
4. **Núcleo de sesión (H1, H2, H4):** registro, login, bloqueo, refresh, logout, guards y matriz 403.
5. **Correo y cuentas del admin (H5, H6):** `notifications`, alta, activación, reenvío, corrección, rol,
   suspensión y reactivación.
6. **Recuperación y perfil (H7, H8).**
7. **Web:** rewrite, `proxy.ts`, `AuthProvider` y las 9 pantallas a 360 y 412 px; E2E con Playwright.
8. **Despliegue y evidencia:** variables en Render y Vercel, migración, semilla, quickstart §4.

Al final de cada fase: parada y revisión con el usuario (CLAUDE.md). Todo el diff de esta spec toca
autenticación y permisos, así que necesita revisión explícita.

## Riesgos y seguimiento

| Riesgo                                                                          | Mitigación                                                                                                                       |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| SC-009 (50 logins en < 2 s) inalcanzable en Render Free por argon2id            | Se mide con k6 en la instancia usada para el piloto (ADR-005); no bajar parámetros de OWASP                                      |
| Brevo sin dominio: remitente sustituido, posible spam                           | Autenticar el dominio en cuanto se compre; verificar límites al crear la cuenta (R7)                                             |
| Arranque en frío de Render a través del proxy de Vercel                         | Medir en D3; reintentos en el cliente para peticiones idempotentes                                                               |
| Cupo de comandos de Upstash (1 lectura por petición autenticada + BullMQ)       | `drainDelay` alto, métricas en D8; plan de pago por uso si se agota (ADR-005)                                                    |
| Compatibilidad de `@nestjs/swagger` y `@node-rs/argon2` con NestJS 12 / Node 24 | Verificar al instalar en la fase 1; planes B: documentación generada desde `z.toJSONSchema` sin Swagger UI y el paquete `argon2` |

## Complexity Tracking

| Tensión con la constitución                                                                                             | Por qué es necesaria                                                                                                     | Alternativa más simple descartada porque                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| **VI** — hay estado de sesión en el servidor (tabla `auth_sessions` + marca en Redis), aunque no en memoria del proceso | FR-013/FR-016/SC-005 exigen revocar en la siguiente petición y FR-015 medir inactividad                                  | Un JWT solo verificado por firma no puede revocarse ni medir inactividad; ver ADR-008                                                 |
| **II** — `auth` pasa su transacción al puerto `AuditRecorder` de `audit`                                                | FR-038 exige que acción y auditoría se confirmen o reviertan juntas                                                      | Auditar por eventos asíncronos o después del commit permite acciones completadas sin registro                                         |
| **V** — el límite por IP se desactiva si Redis cae                                                                      | Los contadores por IP no tienen valor de verdad; replicarlos en PostgreSQL añadiría escrituras por petición              | El bloqueo por email (que sí tiene respaldo en BD) y el costo de argon2 cubren el riesgo durante la caída                             |
| **V** — sin Redis, `POST /auth/password/forgot` responde 503 `SERVICIO_NO_DISPONIBLE` a todos por igual                 | FR-017: la respuesta no puede depender de si el email existe, y el trabajo va por cola (principio VI)                    | Un respaldo directo en PostgreSQL haría el trabajo en la petición y revelaría qué emails existen (research R4); el usuario reintenta  |
| **V** — si Redis falla justo al revocar, una sesión revocada puede seguir válida hasta 60 s (FR-016)                    | La marca `sess:{sid}` evita consultar PostgreSQL en cada petición; si no se puede borrar, caduca sola por su TTL de 60 s | Consultar PostgreSQL en cada petición añade una lectura por petición; con Redis sano la revocación es inmediata (SC-005). Ver ADR-008 |
| **IV** — el script semilla inserta el primer admin en producción                                                        | FR-023: el primer admin no puede crearse desde la web                                                                    | Insertar a mano en Supabase está prohibido; el script es versionado, idempotente y auditado                                           |
| **VII** — `/health` queda fuera de `/api/v1`                                                                            | El health check de Render y la página de estado ya usan `/health` (ADR-005)                                              | Moverlo rompería el despliegue actual sin beneficio                                                                                   |
