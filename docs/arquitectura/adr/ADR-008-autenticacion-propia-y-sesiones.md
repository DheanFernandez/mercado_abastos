# ADR-008: Autenticación propia en NestJS con sesiones revocables

- **Estado:** Aceptado
- **Fecha:** 2026-10-11
- **Relacionado con:** Constitución, principios III, V, VI y IX; ADR-003, ADR-004, ADR-005; spec 001
  (FR-010, FR-013 a FR-016, FR-019, FR-027, FR-039)

## Contexto

La spec 001 exige cosas que un JWT "puro" (firmado y válido hasta que expira) no puede cumplir:

- **Revocación inmediata:** al cerrar sesión, suspender una cuenta, restablecer o cambiar la contraseña o
  cambiar el rol, la siguiente petición de esa sesión debe rechazarse (FR-013, FR-016, FR-027, SC-005).
- **Inactividad y duración máxima:** 30 min sin actividad para admin, 7 días para el resto y 30 días como
  máximo absoluto, todo configurable (FR-015).
- **Sesiones independientes por dispositivo:** cerrar una no cierra las demás (FR-014).
- **Auditoría en la misma transacción** que la acción (FR-038) y reglas propias de la plataforma: cuatro
  roles fijos, alta solo por el admin con enlace de activación, cuentas pendientes y suspendidas.

Además, la constitución fija que el backend es la única puerta (principio III) y que no hay sesiones ni
estado de usuario en la memoria del proceso (principio VI).

## Decisión

### 1. Autenticación propia en el módulo `auth` de NestJS

Usuarios, contraseñas, sesiones, roles y suspensión viven en tablas propias de PostgreSQL gestionadas por
el módulo `auth`. No se usa Supabase Auth.

- Contraseñas con **argon2id** (`@node-rs/argon2`) con los parámetros mínimos de OWASP (19 MiB,
  2 iteraciones, paralelismo 1), configurables por entorno sin bajar de esos mínimos.
- Tokens de activación y recuperación: 32 bytes aleatorios, que se envían una sola vez por correo y se
  guardan **solo como hash SHA-256**.

### 2. Sesiones: access token corto + refresh token rotativo + estado de sesión en PostgreSQL

| Pieza         | Forma                                                                  | Dónde vive                                                         | Vida                                          |
| ------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------- |
| Access token  | JWT HS256 con `sub`, `sid` (id de sesión), `role`, `iat`, `exp`, `aud` | Memoria del frontend; cabecera `Authorization: Bearer`             | 15 min                                        |
| Refresh token | 32 bytes aleatorios, opaco                                             | Cookie `httpOnly`, `Secure`, `SameSite=Lax`; en BD solo su SHA-256 | Hasta la inactividad o el máximo de la sesión |
| Sesión        | Fila en `auth_sessions`                                                | PostgreSQL (verdad) + marca de "activa" en Redis con TTL corto     | 7 días / 30 min sin actividad; 30 días máx.   |

- **Rotación:** cada `POST /auth/refresh` marca el refresh token actual como rotado y emite uno nuevo,
  con una actualización condicional (`... WHERE rotated_at IS NULL`).
- **Detección de reutilización:** si llega un refresh token ya rotado fuera de un margen corto (20 s,
  configurable, para tolerar dos pestañas que refrescan a la vez), se revoca **toda la sesión** y se
  audita. Dentro del margen se responde 401 sin revocar, y el cliente reintenta con la cookie nueva.
- **Guard en cada petición:** verifica la firma y `exp` del JWT y luego que la sesión `sid` sigue activa.
  1. `GET sess:{sid}` en Redis. Si está, la sesión es válida.
  2. Si no está o Redis falla, consulta PostgreSQL: sesión no revocada, dentro de inactividad y máximo,
     y usuario en estado `ACTIVA`. Si es válida, actualiza `last_activity_at` y vuelve a escribir
     `sess:{sid}` con TTL de 60 s (configurable).
  3. Las revocaciones escriben primero en PostgreSQL y después borran `sess:{sid}` de Redis.
- **Inactividad:** se mide con `last_activity_at`, actualizado en cada refresh y en cada consulta a la BD
  del guard (como mucho una vez por TTL de la marca de Redis). El tiempo de inactividad de la sesión se
  fija al crearla según el rol.

### 3. Navegador: mismo sitio mediante rewrites

- La web llama a `/api/v1/*` en su propio dominio. Un rewrite de Next.js (`/api/:path*`) reenvía la
  petición a la API de Render. Para el navegador, la API y la web son el mismo origen, así que la cookie
  del refresh es de primera parte y funciona en Safari/iOS (ITP bloquea las cookies de terceros).
- La cookie se llama `__Secure-mr_rt`, con `Path=/api/v1/auth`, sin `Domain`. Así solo se envía a los
  endpoints de autenticación.
- El access token **nunca** se guarda en `localStorage` ni en cookies; al recargar la página se obtiene
  uno nuevo con `POST /auth/refresh`.
- Las rutas que usan la cookie (`refresh`, `logout`) comprueban además que la cabecera `Origin` sea la de
  la web (defensa en profundidad contra CSRF).

## Por qué respeta el principio VI (backend sin estado)

El principio VI prohíbe **estado de usuario en la memoria del proceso** y exige que cualquier instancia
pueda atender cualquier petición. Con este diseño:

- Ninguna instancia guarda nada de la sesión en memoria. El estado de la sesión vive en PostgreSQL
  (fuente de verdad, principio IV) y una marca de aceleración en Redis (principio V), compartidos por
  todas las instancias.
- La autenticación sigue siendo **JWT**: cada petición lleva un token autocontenido que cualquier
  instancia verifica con el secreto compartido. Lo único que se añade es comprobar el `sid` contra un
  almacén compartido, igual que se consultaría cualquier otro dato del usuario.
- Escalar a N instancias no exige afinidad de sesión (_sticky sessions_) ni cambios de código.
- Si Redis se vacía o cae, el sistema sigue siendo correcto: el guard consulta PostgreSQL. Solo es más
  lento.

Lo que **no** se hace es aceptar un JWT solo por su firma. Eso haría imposible la revocación inmediata
que exige la spec.

## Alternativas consideradas

- **Supabase Auth (GoTrue):** resuelve registro, recuperación y refresh con rotación, pero:
  - los usuarios vivirían en el esquema `auth` de Supabase, fuera del módulo `auth` y de sus
    transacciones, así que no se podría auditar en la misma transacción (FR-038) ni comprobar cuentas
    pendientes y suspendidas con nuestras reglas;
  - el flujo de alta por el admin con enlace de 72 h, el bloqueo por email con mensajes que no revelan
    si existe, la sesión de 30 min solo para admin y la revocación inmediata en cada petición exigirían
    adaptar o envolver su comportamiento;
  - la API tendría que validar tokens emitidos por un tercero, y el frontend usaría su SDK, con el
    riesgo de saltarse el backend como única puerta (principio III);
  - el correo de Supabase Free tiene un cupo muy bajo y plantillas limitadas.
- **Auth.js / NextAuth en el frontend:** coloca la autenticación en la web, en contra del principio III,
  y obliga a sincronizar sesiones entre Next.js y NestJS.
- **Proveedor externo (Auth0, Clerk):** costo y dependencia externa en el camino crítico; los mismos
  problemas de transacción y auditoría que con Supabase Auth.
- **JWT largo sin estado y lista de revocación:** necesita igualmente un almacén compartido para la
  lista negra, y la inactividad no se puede medir sin estado. Es más complejo y menos claro que una
  tabla de sesiones.
- **Sesión clásica con cookie y estado en servidor (sin JWT):** sería válida, pero contradice el texto
  del principio VI ("la autenticación usa JWT") y obligaría a enmendar la constitución.
- **Cookies entre sitios (web en Vercel y API en Render con `SameSite=None`):** Safari/iOS las bloquea
  por defecto. Por eso se usan rewrites.

## Consecuencias

- ✅ Revocación efectiva en la siguiente petición, sesiones por dispositivo y auditoría transaccional.
- ✅ El robo de un refresh token se detecta cuando se usa el original, y se revoca la sesión.
- ✅ El access token no es accesible por JavaScript persistente ni viaja en cookies, y la cookie del
  refresh no es legible desde JavaScript.
- ⚠ Cada petición autenticada hace una lectura en Redis, y una consulta a PostgreSQL por sesión activa
  como mucho una vez por minuto. Hay que vigilar el cupo de comandos de Upstash (ADR-005).
- ⚠ Si Redis falla **justo** al revocar, una sesión puede seguir válida hasta que caduque su marca
  (60 s como máximo). Es un riesgo residual aceptado y documentado en el plan.
- ⚠ Todo el tráfico de la API pasa por Vercel. Hay que desactivar la caché de los rewrites externos
  (`Cache-Control: no-store` en la API) y la API debe tomar la IP del cliente de las cabeceras de Vercel
  solo cuando la petición venga de Vercel (secreto de origen, ver research de la spec 001).
- ⚠ Toda la seguridad de la autenticación es responsabilidad del proyecto: pruebas de permisos, de
  rotación y de bloqueo obligatorias (principio XI).
