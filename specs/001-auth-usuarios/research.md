# Research: 001-auth-usuarios

Decisiones técnicas de la fase 0. Las decisiones 1 a 9 las fijó el usuario y aquí se concretan; las demás
resuelven lo que la spec y el stack dejaban abierto. Formato: decisión, razón y alternativas.

---

## R1. Autenticación propia en NestJS

- **Decisión:** módulo `auth` propio con tablas en PostgreSQL. Detalle y alternativas en
  [ADR-008](../../docs/arquitectura/adr/ADR-008-autenticacion-propia-y-sesiones.md).
- **Razón:** auditoría en la misma transacción (FR-038), revocación inmediata (FR-016), flujo de alta con
  activación (FR-021) y backend como única puerta (principio III).
- **Alternativas:** Supabase Auth, Auth.js, Auth0/Clerk, JWT sin estado con lista negra (ver ADR-008).

## R2. Sesiones, JWT y refresh

- **Decisión:**
  - Access token JWT HS256 de 15 min firmado con `JWT_SECRET` (ya validado en `env.schema.ts`, ≥ 32
    caracteres). Claims: `sub` (id del usuario), `sid` (id de sesión), `role`, `iat`, `exp`,
    `aud: "mercado-web"`, `iss: "mercado-api"`. Librería **`jose`** (ESM nativo, sin acoplar el dominio
    a NestJS).
  - Refresh token opaco de 32 bytes (`base64url`), guardado como SHA-256 en `auth_refresh_tokens`, con
    rotación en cada uso y detección de reutilización (revoca la sesión). Margen de 20 s para refrescos
    simultáneos de dos pestañas: dentro del margen se responde `401 REFRESH_ROTADO` sin revocar.
  - El frontend serializa los refrescos entre pestañas con la **Web Locks API** (`navigator.locks`) para
    que el margen casi nunca se use.
  - Guard: firma → `exp` → `GET sess:{sid}` en Redis → si no está o Redis falla, consulta en PostgreSQL y
    vuelve a escribir la marca con TTL de 60 s.
  - Inactividad (FR-015): `idle_timeout_seconds` se fija en la sesión al crearla según el rol (admin
    1800 s; resto 604 800 s). `last_activity_at` se actualiza en cada refresh y en cada consulta del guard
    a la BD (como mucho una vez por minuto por sesión). Precisión de la inactividad: ±1 min.
  - Máximo absoluto: `absolute_expires_at = created_at + 30 días` (FR-015). El refresh nunca lo extiende.
- **Razón:** cumple FR-013 a FR-016 sin estado en memoria (principio VI). PostgreSQL es la verdad
  (principio IV) y Redis solo ahorra consultas (principio V).
- **Alternativas:**
  - Marcar en Redis las revocaciones en vez de las sesiones activas: si Redis se vacía, se aceptarían
    sesiones revocadas. No es correcto sin Redis.
  - Actualizar `last_activity_at` en cada petición: una escritura por petición, innecesaria a esta escala.
  - `@nestjs/jwt`: válido, pero `jose` es más pequeño, sin dependencias y funciona igual en la web si
    algún día hace falta.
- **Riesgo residual:** si Redis falla justo al revocar, la marca `sess:{sid}` puede durar hasta 60 s. En
  operación normal la revocación es inmediata (SC-005).

## R3. Cookies, rewrites, CORS y Vercel

- **Decisión:**
  - **Rewrite** en `apps/web/next.config.ts`: `/api/:path*` → `${API_ORIGIN}/api/:path*`. `API_ORIGIN` es
    una variable solo de servidor que se lee al compilar. Se ha revisado la guía de rewrites de Next.js 16
    (`node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/rewrites.md`):
    admite destinos externos.
  - **Cookie de refresh:** `__Secure-mr_rt`, `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth`, sin
    `Domain` (cookie del dominio de la web). `Max-Age` = lo que quede hasta el vencimiento absoluto de la
    sesión. En local (`http://localhost`) Chrome y Firefox aceptan `Secure`; si un navegador no lo hace,
    `COOKIE_SECURE=false` solo en desarrollo, con el nombre sin prefijo.
  - **CORS:** con el rewrite, el navegador ve un solo origen y `/api/v1` **no necesita CORS**. Se mantiene
    `CORS_ORIGINS` para `/health` (página de estado) y para Swagger, sin `credentials`. No se habilita CORS
    con credenciales: las cookies solo funcionan a través del rewrite.
  - **CSRF:** `SameSite=Lax` impide enviar la cookie en POST desde otros sitios. Además, `refresh` y
    `logout` exigen que la cabecera `Origin` coincida con `APP_WEB_URL`. Las demás rutas usan
    `Authorization: Bearer`, que un sitio ajeno no puede añadir.
  - **Caché de Vercel:** desde abril de 2026, Vercel respeta por defecto los `Cache-Control` de los
    rewrites a orígenes externos en proyectos nuevos. La API responde `Cache-Control: no-store` en todo
    `/api/v1`, y `vercel.json` añade `x-vercel-enable-rewrite-caching: 0` para `/api/:path*` como segunda
    barrera.
  - **IP del cliente** (auditoría y límites por IP): en una petición que llega por Vercel, la conexión que
    ve la API es la de Vercel, y Vercel envía la IP real en `x-real-ip` / `x-forwarded-for`. Una petición
    directa a Render podría falsificar esas cabeceras. Por eso:
    - `apps/web/src/proxy.ts` (el `middleware` se llama `proxy` en Next.js 16; corre en Node.js y puede
      añadir cabeceras a los destinos del rewrite) añade `x-origin-secret: ${ORIGIN_SECRET}` a `/api/*`;
    - la API solo confía en `x-real-ip` si `x-origin-secret` coincide (comparación de tiempo constante).
      Si no, usa la IP que entrega el proxy de Render (`trust proxy` = 1 salto).
  - **Despliegue en Vercel:** nuevas variables `API_ORIGIN` y `ORIGIN_SECRET` (Production y Preview). Cada
    entorno de vista previa apunta a la API de producción salvo que se configure otra. `NEXT_PUBLIC_API_URL`
    se mantiene solo para la página de estado.
  - **Arranque en frío:** la primera petición tras el arranque en frío de Render (decenas de segundos)
    pasa por Vercel. Hay que medir en D3 si el proxy de Vercel corta antes. El frontend reintenta las
    peticiones idempotentes (`GET`, `refresh`) igual que `api-status.tsx`.
- **Razón:** Safari/iOS bloquea las cookies de terceros, y el mismo origen elimina CORS con credenciales
  y simplifica CSRF.
- **Alternativas:**
  - Dominio propio con subdominios (`app.` y `api.`) y cookie del mismo sitio: es la solución definitiva
    cuando exista el dominio (ficha §14), y el diseño actual es compatible.
  - `routes` con `transforms` en `vercel.json` para el secreto de origen: Vercel lo documenta, pero
    convive mal con el enrutado del framework. `proxy.ts` es la vía nativa de Next.js 16.
  - Confiar siempre en `x-forwarded-for`: permitiría falsificar la IP y eludir el límite por IP.

## R4. Contraseñas y tokens de un solo uso

- **Decisión:**
  - **argon2id** con el paquete **`@node-rs/argon2`** (binarios precompilados por plataforma vía napi-rs,
    incluidos Windows x64 y Linux x64; no requiere compilación nativa ni `node-gyp`).
  - Parámetros: los mínimos recomendados por OWASP para argon2id, `memoryCost=19456` (19 MiB),
    `timeCost=2`, `parallelism=1`, **configurables por entorno** (`ARGON2_MEMORY_KIB`,
    `ARGON2_TIME_COST`, `ARGON2_PARALLELISM`). La validación de entorno rechaza valores por debajo de
    esos mínimos. Los hashes se guardan en formato PHC, que incluye los parámetros, así que cambiarlos no
    invalida las contraseñas existentes (se puede rehacer el hash al iniciar sesión).
  - Un semáforo limita a 4 los cálculos simultáneos por instancia, para no agotar los 512 MB de Render
    Free.
  - Para tiempos uniformes (FR-009), si el email no existe se verifica contra un hash ficticio
    precalculado. Criterio de "tiempo similar" (FR-009, FR-017, SC-006): la diferencia entre las
    medianas de las respuestas de cada caso es menor del 30 %. En el login (FR-009) y en la recuperación (FR-017) la prueba toma
    **30 muestras por caso tras descartar 3 rondas de calentamiento** (antes, 20 sin calentamiento, y
    fallaba a veces por ruido de la primera petición; en CI el login llegó a medir un 59 %). En la
    recuperación, además, deja terminar el worker entre petición y petición,
    para que su trabajo no compita por CPU con la medición siguiente. Se compara la mediana, no la media, y
    el umbral sigue en el 30 %: no se relajó.
  - **Timeout en CI (2026-11-11):** con 2 × (3 + 30) peticiones con argon2, la prueba H7-1 superó el
    timeout por defecto de 5 s en GitHub Actions (en local tarda 4,6 s, ya al límite). Se amplió a
    **30 s** el timeout de H7-1 y de la prueba de FR-009 SC-006 del login (commit `b425886`). Solo cambia
    cuánto puede durar la prueba, no lo que mide: el número de muestras y el umbral del 30 % siguen
    igual. Con eso queda **resuelta la decisión 3 (prueba inestable en CI)**: las 197 pruebas e2e pasan
    en local y en CI.
  - **Solicitud de recuperación (FR-017), decisión del 2026-11-08 por cola:** a diferencia del login,
    aquí no hay un argon2 que domine el tiempo: emitir el enlace y encolar el correo solo para las
    cuentas ACTIVA haría la respuesta medible y revelaría qué emails existen. Por eso
    `POST /auth/password/forgot` **siempre** hace lo mismo: encola un trabajo en la cola BullMQ
    `recuperacion` y responde 202. No busca la cuenta ni hace nada más en la petición, y no deja trabajo
    en la memoria del proceso (principio VI), así que cualquier instancia puede atender la petición y
    otra procesar el trabajo.
    - **Orden en la petición:** primero el límite por IP (429, guard `@LimitePorIp('recuperacion')`) y
      después el encolado. Una petición limitada no encola nada.
    - **Trabajo:** `{ email, ip, requestId }`: el email ya normalizado y la IP y el `request_id` de la
      petición, para que el worker audite con ellos (FR-035). Nada más: ni token, ni nombre ni datos de la
      cuenta.
      Opciones: 5 intentos con espera exponencial desde 30 s, `removeOnComplete: { age: 3600 }` y
      `removeOnFail: { age: 86400 }`, para que los emails no se acumulen en Redis.
    - **Worker (en el módulo `auth`, mismo proceso, `drainDelay` alto):** busca la cuenta; si no existe
      o no está ACTIVA, solo audita y termina, sin efectos visibles. Si está ACTIVA, emite el enlace
      (solo su SHA-256, FR-020), lo envía con `EncolarCorreo`, la misma cola de correo de R7 (no se
      duplica la lógica de envío), y audita sin el token. Si el correo no puede encolarse, el trabajo
      falla y se reintenta; cada reintento emite un enlace nuevo, que invalida el anterior.
    - **Cierre del worker:** forzado (`close(true)`), igual que la cola de correo, porque un cierre ordenado
      se cuelga si Redis no responde. Un trabajo en curso se recupera como estancado y se repite; repetirlo es
      seguro (idempotente): emite un enlace nuevo, que invalida el anterior, y el último correo es el válido.
    - **Sin Redis:** si el encolado falla o tarda más de 2 s, responde **503 `SERVICIO_NO_DISPONIBLE`
      a todas las peticiones por igual** (no revela si la cuenta existe) y registra el error con
      `LoggerSeguro`, sin el email. El usuario puede volver a pedirlo. Es una excepción más del
      principio V (ver Complexity Tracking del plan): la recuperación no tiene respaldo en PostgreSQL
      porque cualquier trabajo que dependa de si la cuenta existe delataría qué emails están registrados.
    - **Corrección anterior, superada:** el 2026-11-08 se decidió responder 202 y seguir en segundo
      plano dentro del proceso (`Promise` en memoria y `beforeApplicationShutdown` para esperarlas).
      Quedó **superada por esta decisión** el mismo día: dejaba estado de trabajo en el proceso (principio
      VI) y se perdía si la instancia se reiniciaba.
  - Tokens: `crypto.randomBytes(32)` → `base64url` en el enlace; en BD se guarda `sha256` en hex. El
    consumo es atómico:
    `UPDATE ... SET used_at = :ahora WHERE token_hash = $1 AND used_at IS NULL AND invalidated_at IS NULL AND expires_at > :ahora RETURNING user_id`.
    `:ahora` es la hora del puerto `Reloj` de la aplicación, no `now()` de la BD: la emisión
    (`created_at`, `expires_at`) y el consumo usan la misma fuente de tiempo, y las pruebas pueden
    avanzar el reloj para comprobar la caducidad de 72 h y 30 min.
  - Los enlaces llevan el token en el **fragmento** (`/restablecer#t=...`, `/activar#t=...`), que no se
    envía al servidor ni aparece en logs ni en `Referer`. Además, esas páginas envían
    `Referrer-Policy: no-referrer`.
- **Razón:** argon2id es la recomendación actual de OWASP. SHA-256 basta para tokens de alta entropía
  (no hace falta un hash lento).
- **Alternativas:** bcrypt (límite de 72 bytes y menos resistente a GPU); el paquete `argon2`
  (node-argon2): muy usado, pero depende de binarios nativos que en algunas plataformas obligan a
  compilar con `node-gyp`. Queda como plan B si `@node-rs/argon2` diera problemas en Render.
- **Riesgo (SC-009):** Render Free ofrece ~0,1 CPU. Cada argon2id con estos parámetros puede tardar
  cientos de ms, así que 50 inicios de sesión simultáneos en menos de 2 s **no son alcanzables en el plan
  gratuito**. SC-009 se mide con k6 (D26) en la instancia usada para el piloto (ADR-005). No se
  bajan los parámetros por debajo del mínimo de OWASP.

## R5. Bloqueo por intentos fallidos y límites por IP

- **Decisión:**
  - **Bloqueo por email (FR-010):** clave Redis `auth:fail:{sha256(email)}` con `INCR` + `PEXPIRE`
    (script Lua atómico) y ventana de 15 min. Al llegar a 5 se crea `auth:lock:{sha256(email)}` con TTL
    de 15 min. Un inicio de sesión correcto borra ambas claves, y un restablecimiento de contraseña
    también (FR-019). Se aplica igual a emails que no existen.
  - **Qué cuenta como fallo:** un login con contraseña incorrecta (`LOGIN_FALLIDO`, causa
    `CREDENCIALES`, también para emails inexistentes), un login contra una cuenta pendiente de
    activación (`LOGIN_FALLIDO`, causa `PENDIENTE`) y una contraseña actual incorrecta en
    `POST /me/password` (`CONTRASENA_CAMBIADA` con resultado `RECHAZADO` y causa `CONTRASENA_ACTUAL`,
    FR-029). Los intentos rechazados por bloqueo o por suspensión no suman.
  - **Cuentas pendientes (corrección del 2026-10-11, durante la implementación):** sus fallos cuentan
    igual que los de una cuenta activa o un email inexistente. Si no contaran, tras 5 intentos un email
    pendiente nunca respondería 429 y uno activo sí, y un atacante podría deducir qué cuentas pendientes
    existen (FR-009, SC-006). La causa `PENDIENTE` se mantiene en la auditoría para el admin.
  - **Qué reinicia el contador:** un login correcto (`LOGIN_OK`), un restablecimiento con enlace
    (`RECUPERACION_USADA`, FR-019) y una activación de cuenta (`CUENTA_ACTIVADA`).
  - **Respaldo sin Redis:** si Redis falla, el contador se calcula con la auditoría. El módulo `audit`
    expone `contarFallosRecientes(emailNormalizado, usuarioId | null, desde)`: cuenta las filas con
    `entity_type = 'EMAIL'`, `entity_id = emailNormalizado` y una de las causas anteriores,
    posteriores al último evento de reinicio de ese usuario y dentro de la ventana. FR-010 y FR-019 siguen
    cumpliéndose sin Redis.
  - **Límites por IP (FR-011):** ventana fija en Redis (`INCR` + `PEXPIRE`):
    - registro: 5 por hora;
    - login: 20 por 15 min;
    - renovación de sesión (`refresh`): 120 por 15 min;
    - cierre de sesión (`logout`): 60 por 15 min;
    - recuperación: 5 por hora;
    - activación y restablecimiento: 10 por hora.
      Los límites de `refresh` y `logout` son altos porque muchos celulares comparten IP pública
      (CGNAT) y cada pestaña refresca cada 15 min. Responde `429` `DEMASIADAS_PETICIONES` con
      `Retry-After`. **Si Redis falla, el límite por IP se desactiva** (degradación aceptada: el bloqueo
      por email y el costo de argon2 siguen protegiendo).
  - **Fallo rápido de Redis:** ioredis reintenta y encola los comandos mientras no hay conexión, lo que
    colgaría las peticiones. El cliente que usan la marca de sesión, los contadores y los límites se
    crea con `enableOfflineQueue: false`, `maxRetriesPerRequest: 1` y `commandTimeout` de 500 ms, y
    el encolado de correo en BullMQ tiene un tiempo límite de 2 s. Así, con Redis caído, cada uso de
    Redis falla en menos de 1 s y se aplica el respaldo.
  - Todos los parámetros (incluidos los seis límites por IP) se leen de variables de entorno con
    valores por defecto.
- **Razón:** es lo que decidió el usuario. ADR-003 ya sitúa los contadores de rate limiting en Redis, y
  el respaldo por auditoría evita que una regla de seguridad dependa solo de Redis (principio V).
- **Alternativas:** `@nestjs/throttler` con almacén Redis (no cubre el bloqueo por email ni el respaldo);
  contador de fallos en la tabla `users` (escritura en cada fallo y no sirve para emails inexistentes).

## R6. Auditoría inmutable y transaccional

- **Decisión:**
  - Tabla `audit_log` del módulo `audit`. La migración añade a mano, en el SQL generado (ADR-006):
    - la función `audit_log_inmutable()`, que lanza una excepción;
    - los triggers `BEFORE UPDATE OR DELETE ... FOR EACH ROW` y `BEFORE TRUNCATE ... FOR EACH STATEMENT`.
  - Puerto `AuditRecorder` en `audit/application`, que el módulo `audit` exporta. Su método
    `registrar(entrada, tx?)` recibe opcionalmente la transacción en curso. Así `auth` audita dentro de
    su transacción **sin tocar la tabla de otro módulo** (la escritura la hace el repositorio de `audit`).
  - Las acciones rechazadas (login fallido, 403, token inválido) se auditan fuera de transacción, porque
    no hay cambio que revertir.
  - Excepción: `ACTIVACION_ENVIADA` y `ACTIVACION_REENVIADA` se auditan **después del commit**, fuera
    de la transacción, porque registran el resultado del encolado del correo (`ENCOLADO` o
    `NO_ENCOLADO`), y el correo se encola después del commit (R7). La acción crítica (crear la cuenta,
    corregirla o emitir el enlace) sí queda auditada dentro de su transacción (`USUARIO_CREADO`,
    `USUARIO_CORREGIDO`); en el reenvío, el enlace emitido queda en `auth_one_time_tokens` aunque falle
    la auditoría posterior. Si esa auditoría falla, se registra en el log y la respuesta no cambia,
    porque la operación ya está confirmada.
  - Los 403 los audita un filtro de excepciones global. Un fallo al auditar un 403 se registra en el log
    y no cambia la respuesta.
  - `details` (jsonb) nunca incluye contraseñas, tokens, cookies ni cabeceras `Authorization`. Un test
    recorre todos los tipos de evento y comprueba que no aparecen (FR-037).
- **Razón:** FR-036 exige inmutabilidad en la propia BD, no solo en el código. FR-038 exige atomicidad.
- **Alternativas:**
  - Un rol de BD dedicado `app_api` sin `UPDATE`/`DELETE` sobre `audit_log`: es más fuerte (el
    propietario de la tabla puede desactivar triggers). Queda como endurecimiento para el piloto (D28),
    porque exige cambiar la conexión del pooler.
  - Auditar por eventos asíncronos: rompe FR-038.
- **Limitación conocida:** el usuario `postgres` de Supabase, propietario de la tabla, podría ejecutar
  `ALTER TABLE ... DISABLE TRIGGER`. El trigger protege frente a la aplicación y a errores, no frente a
  un administrador de la BD.

## R7. Correo: puerto, cola y proveedor

- **Decisión:**
  - Puerto `EmailSender` (`enviar({ para, asunto, html, texto })`) en el módulo `notifications`, con
    adaptadores:
    - `ConsoleEmailSender`: desarrollo y pruebas. Escribe el correo en el log (con los secretos redactados,
      así que el enlace no se ve); además, **solo con `EMAIL_PROVIDER=console` y `NODE_ENV=development` literal en `process.env`** (no el valor por defecto que `parseEnv` aplica si falta)
      (FR-042), `BuzonLocalCorreos` guarda cada correo completo en `apps/api/.correos/<fecha>-<tipo>.txt`
      (carpeta ignorada por git, resuelta respecto a la raíz de `apps/api` y no al directorio de trabajo). En `test`, `production` o
      cualquier otro entorno no escribe nada. Un fallo al escribir el archivo solo se registra. Antes de
      FR-042 el enlace de un correo de consola no podía leerse en local. En pruebas lo guarda en
      memoria para leer el enlace.
    - `BrevoEmailSender`: producción, por la API HTTP de Brevo (`POST /v3/smtp/email`) con `fetch`, sin
      SDK.
  - Selección con `EMAIL_PROVIDER=console|brevo`.
  - **Cola BullMQ `email`** en el mismo proceso de la API: el caso de uso encola **después del commit**.
    - Reintentos: 5 con espera exponencial desde 30 s.
    - `removeOnComplete: true` y `removeOnFail: { age: 86400 }`, para que el enlace con token no quede
      guardado en Redis más de lo necesario.
    - Sondeo moderado (`drainDelay`) para no gastar el cupo de Upstash.
  - Si el encolado falla (Redis caído), se registra en el log y en la auditoría
    (`detalles.correo = "NO_ENCOLADO"`). La operación no falla: el usuario puede volver a pedir el enlace
    y el admin puede reenviar la activación (FR-021a).
- **Proveedor propuesto: Brevo, plan gratuito.**
  - **300 correos/día** y correo transaccional por API incluido en el plan gratuito, según las fuentes
    consultadas. Basta para el piloto.
  - **Sin dominio propio:** Brevo no permite autenticar dominios de correo gratuito (`@gmail.com`).
    Mientras no haya dominio autenticado, sustituye el remitente por una dirección suya (en
    transaccional, del tipo `…@…t-sender-sib.com`). El correo se entrega, pero con un remitente poco
    reconocible y más riesgo de ir a spam. Además, el plan gratuito añade la marca "Sent with Brevo".
  - **Plan:** usar Brevo así durante el desarrollo y autenticar el dominio (SPF, DKIM, DMARC) en cuanto
    se compre (ficha §14). Es solo configuración, no cambia el código.
  - **Hay que verificarlo** al crear la cuenta en D3: los límites salen de páginas de comparación y de la
    ayuda de Brevo, y los proveedores los cambian.
  - **Verificado el 2026-11-11 (T119):**
    - El plan gratuito permite **300 correos al día**.
    - Remitente: "Mercado de Abastos", con una dirección `@gmail.com` **verificada** en Brevo. Brevo no lo
      sustituye por su dominio.
    - Un correo de activación real quedó como enviado, entregado, abierto y con clic, y la cuenta se
      activó.
    - Brevo avisa de que la firma DKIM es la "Predeterminada" y de que no se recomienda un dominio gratuito
      para DMARC. Riesgo: posible spam en algunos proveedores.
    - Se mantiene el plan de autenticar un dominio propio (SPF, DKIM, DMARC).
- **Alternativas:**
  - **Resend:** sin dominio verificado solo envía al email del propio titular de la cuenta (403 para
    otros destinatarios). Gratis: 100/día y 3000/mes. Descartado hasta tener dominio, y luego
    reconsiderable.
  - **Mailjet:** 200/día; también exige remitente verificado y tiene restricciones similares.
  - **SMTP de Gmail con contraseña de aplicación:** frágil, con límites no documentados para este uso, y
    los planes gratuitos de alojamiento suelen bloquear el SMTP saliente. Se prefiere una API HTTP.
- **Fuentes consultadas:** ayuda y comunidad de Brevo (autenticación de dominio y remitentes gratuitos),
  documentación de Resend y comparativas de 2026 (agentdeals.dev, costbench.com, sendlayer.com).

## R8. Validación compartida con zod

- **Decisión:**
  - `@mercado/shared` añade `zod` (^4, la misma versión que la API) y exporta:
    - esquemas: `registroSchema`, `loginSchema`, `olvideSchema`, `restablecerSchema`, `activarSchema`,
      `perfilSchema`, `cambioContrasenaSchema`, `altaUsuarioSchema`, `correccionUsuarioSchema`,
      `cambioRolSchema`, `motivoSchema`, `filtroUsuariosSchema`;
    - enums `Rol`, `EstadoCuenta`, `AccionAuditoria`;
    - el catálogo `CodigoError` y los tipos de respuesta.
  - La normalización del email (`trim` + minúsculas) está en el esquema.
  - En la API, un `ZodValidationPipe` propio convierte los errores al formato uniforme
    `{ statusCode: 400, code: "VALIDACION", message, details: { campos: [{ campo, mensaje }] } }` con
    mensajes en español (FR-041).
  - OpenAPI: `z.toJSONSchema()` (zod 4) alimenta los esquemas de `@nestjs/swagger` en `/api/docs`. El
    contrato de referencia es `contracts/openapi.yaml`, y una prueba de integración compara las rutas
    publicadas con él.
- **Razón:** principio VII, con un solo origen de validación para la web y la API.
- **Alternativas:** `class-validator` (duplicaría esquemas y no se comparte con la web); `nestjs-zod`
  (dependencia de terceros sobre NestJS 12, aún sin verificar).

## R9. Pruebas e infraestructura de pruebas

- **Docker:** instalado (`Docker version 29.8.0`, `Docker Compose v5.5.1`).
- **Decisión:**
  - **Unitarias (Vitest, `pnpm test`):** dominio y aplicación sin BD, con puertos simulados. Los nombres
    llevan el requisito: `"FR-010 bloquea el email tras 5 fallos seguidos"`, `"RB-12 registra la
suspensión con motivo y actor"`.
  - **Integración (`pnpm --filter api test:e2e`):** NestJS completo + Supertest contra **PostgreSQL 17 y
    Redis 7 reales**.
    - **Local:** `docker-compose.test.yml` en la raíz con `postgres:17-alpine` (puerto 54329) y
      `redis:7-alpine` (puerto 63799), con datos en `tmpfs` para que sean desechables. Scripts:
      `pnpm test:infra:up` / `pnpm test:infra:down`.
    - **Esquema:** un `globalSetup` de Vitest crea una BD limpia y aplica en orden los
      `supabase/migrations/*.sql` (los mismos archivos que aplica Supabase CLI) con postgres.js. Entre
      archivos de prueba se vacían las tablas con `TRUNCATE ... CASCADE` (salvo `audit_log`, que se
      recrea por base de datos de prueba, porque el trigger impide truncarla).
    - **GitHub Actions:** un job nuevo `integracion` en `ci.yml` con `services: postgres:17-alpine` y
      `redis:7-alpine`, `--health-cmd` y variables `DATABASE_URL`/`REDIS_URL` de prueba. Se ejecuta en
      paralelo con el job actual y ambos son obligatorios para fusionar.
    - **Redis caído:** las pruebas de respaldo (guard, bloqueo) usan un cliente Redis apuntando a un
      puerto cerrado, sin parar el contenedor.
    - **Correo:** `EMAIL_PROVIDER=console`; las pruebas leen el último correo del adaptador en memoria
      para obtener el token.
  - **Permisos:** una prueba parametrizada por cada endpoint y rol no permitido (SC-003).
  - **E2E móvil (Playwright, perfil 360 px):** registro, login, recuperación y activación. Se añade en
    `tests/e2e/`.
- **Razón:** principio XI; las migraciones reales también se prueban en CI.
- **Alternativas:** Testcontainers (más lento en Windows y otra dependencia); BD de Supabase para pruebas
  (lenta, compartida y con cupo).

## R10. Seguridad en Supabase: RLS en tablas expuestas

- **Decisión:** todas las tablas nuevas del esquema `public` se crean con
  `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` y **sin políticas**. Supabase publica `public` por su API
  REST (PostgREST) a quien tenga la clave `anon`; con RLS sin políticas, los roles `anon` y
  `authenticated` no ven nada. La API se conecta como propietario de las tablas, que no está sujeto a
  RLS, así que no le afecta.
- **Razón:** principio III. Sin esto, `users` y `audit_log` serían legibles con la clave pública de
  Supabase.
- **Alternativas:** un esquema propio no expuesto (`app`). Es válido, pero obliga a configurar
  `search_path` y drizzle-kit, y la convención de Supabase es RLS.

## R11. Script del admin inicial

- **Decisión:** `pnpm --filter api db:seed-admin` lee `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`,
  `SEED_ADMIN_PHONE` y `SEED_ADMIN_PASSWORD` del entorno.
  - Crea el admin en estado `ACTIVA` con `created_via = 'SEED'` usando
    `INSERT ... ON CONFLICT (email) DO NOTHING`. Si ya existe, no cambia nada (FR-023).
  - Audita `USUARIO_CREADO` con `details.via = "seed"`. No imprime la contraseña.
  - Valida con su propio esquema solo lo que usa: `DATABASE_URL`, `SEED_ADMIN_*` y, opcionales,
    `ARGON2_*`. No exige `REDIS_URL`, `JWT_SECRET` ni las demás variables de la API.
  - Si el email ya pertenece a una cuenta con otro rol, no la modifica y termina con código 1.
  - Reutiliza los casos de uso del módulo `auth` (contexto de aplicación de NestJS sin HTTP).
- **Razón:** el admin no puede crearse desde la web, y un script versionado e idempotente no es un
  "cambio manual" (principio IV).

## R11b. Suspensión y cambio de rol de admins sin quedarse sin admins activos

- **Decisión:** la suspensión (FR-026) y el cambio de rol (FR-024) toman el mismo bloqueo transaccional
  `pg_advisory_xact_lock` **antes** de bloquear la fila del usuario. Si la operación quita un admin
  activo, cuenta los demás admins activos dentro de la misma transacción, y si no queda ninguno responde
  `OPERACION_NO_PERMITIDA`. Quita un admin activo suspender a un admin `ACTIVA`, o cambiar el rol de un
  admin `ACTIVA` a `COMERCIANTE` o `REPARTIDOR`. Degradar a un admin pendiente o suspendido no
  quita admins activos, así que no hace falta contarlos. Un rechazo no escribe en `audit_log`, igual que
  el resto de rechazos de negocio de estos casos de uso: la transacción se revierte entera.
- **Razón:** "nadie se suspende ni se cambia el rol a sí mismo" no basta. Dos admins pueden suspenderse
  o degradarse mutuamente a la vez (o uno suspender al otro mientras este lo degrada): cada transacción
  bloquea una fila distinta, ve al otro admin activo y ambas confirman. Un único bloqueo común serializa
  todas estas operaciones, y la segunda cuenta ya con el resultado de la primera. Como se toma siempre
  primero, no produce interbloqueos con el `SELECT ... FOR UPDATE` de la fila. A esta escala, serializar
  suspensiones y cambios de rol no tiene un costo apreciable.
- **Alternativas:** `SELECT ... FOR UPDATE` de todos los admins activos (interbloqueo con el bloqueo de la
  fila del afectado, según el orden); aislamiento `SERIALIZABLE` (obliga a reintentar los fallos de
  serialización); dos bloqueos distintos para suspensión y rol (no cubre el caso mixto).

## R12. Prefijo, errores y cabeceras comunes

- **Decisión:**
  - `app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] })`, para que el health check de
    Render siga en `/health`.
  - Filtro global de errores con el formato de ADR-004 y `code` de `CodigoError`.
  - `Cache-Control: no-store` en `/api/v1`.
  - `X-Request-Id` (generado o recibido) en los logs y en `audit_log.request_id`.
  - Swagger en `/api/docs`.
- **Razón:** principio VII.

## R14. Perfil y cambio de contraseña (H8): decisiones de la implementación

Huecos de la spec que se resolvieron con la opción más simple y segura:

- **Sin id en las rutas:** `GET/PATCH /me` y `POST /me/password` operan siempre sobre el usuario de la sesión
  (`sub` del token). Ninguna ruta ni cuerpo recibe un id, así que nadie lee ni edita el perfil de otro; `/me/{id}`
  no existe (404).
- **Auditoría de la edición del perfil:** FR-034 no la lista, pero se audita como `USUARIO_CORREGIDO` con el propio
  usuario como actor y los cambios antes/después, en la misma transacción. No añade una acción nueva.
- **Cambio de contraseña correcto:** no reinicia el contador de fallos (R5 solo lo reinicia el login correcto, el
  restablecimiento y la activación). Cierra las demás sesiones (`CAMBIO_CONTRASENA`) y deja abierta la actual.
- **Bloqueo:** con la cuenta bloqueada por intentos fallidos responde 429 sin verificar la contraseña y sin auditar
  (solo el login audita los rechazos por bloqueo, FR-034).
- **Misma contraseña:** una nueva igual a la actual se acepta; la spec no lo prohíbe.
- **Reutilización:** el cambio usa `restablecerContrasena` del repositorio (misma actualización condicional a
  cuenta ACTIVA) y `RevocarSesiones.revocarTodas` con la sesión excluida; la edición usa `calcularCorreccion`.

## R13. Frontend (Next.js 16)

- **Decisión:**
  - Rutas `app/(publico)/registro`, `ingresar`, `recuperar`, `restablecer`, `activar`;
    `app/(cuenta)/perfil`; `app/(admin)/admin/usuarios` (listado, alta, detalle con suspensión, rol y
    correcciones).
  - Un `AuthProvider` cliente mantiene el access token en memoria. Al montar llama a `POST /auth/refresh`
    para restaurar la sesión y refresca cuando expira o ante un 401.
  - Formularios con los esquemas de `@mercado/shared`.
  - Diseño móvil primero a 360–412 px (FR-040).
  - Las páginas admin se ocultan a otros roles (FR-033); la protección real está en la API.
- **Guías leídas** (`proxy.md` de Next 16.4.5, T105). Diferencias con lo planeado:
  - `middleware` pasó a llamarse `proxy` (`src/proxy.ts`, función `proxy`), con `matcher: '/api/:path*'`.
  - El reenvío a la API se hace **en el proxy** con `NextResponse.rewrite(destino, { request: { headers } })`
    y no con `rewrites` de `next.config.ts` (T106): así se añade `x-origin-secret` en el mismo paso y no
    se depende de que Next propague las cabeceras del proxy a un rewrite externo. `API_ORIGIN` se lee en
    cada petición. Verificado en local: registro, refresh con cookie y `Referrer-Policy: no-referrer`.
  - `cacheComponents` está activo: las pantallas son componentes cliente (la sesión vive en memoria) y
    el detalle `[id]` usa `useParams` dentro de `Suspense`.
- **Pruebas de la web (Playwright mínimo, versión reducida de T110/T111):** `apps/web/e2e/auth.spec.ts`
  con perfil móvil de 375 px: alta por el admin → enlace del buzón `apps/api/.correos` → activación →
  ingreso; "olvidé mi contraseña" → enlace del buzón → restablecer → ingreso con la nueva; sin
  desplazamiento horizontal en ingresar y perfil. Script `pnpm test:web:e2e`.
  - **No está en el CI:** no levanta nada (sin `webServer`); necesita `pnpm dev:infra:up`,
    `dev:db:migrate`, `dev:seed-admin` y `pnpm dev` en marcha, con `EMAIL_PROVIDER=console` y
    `NODE_ENV=development` para que exista el buzón. Pendiente para el CI: `webServer` con API y web
    contra el Docker de pruebas y los proyectos de 360 y 412 px de T110.
  - Los resultados se escriben en el temporal del sistema: Turbopack vigila todo el monorepo y, si se
    escriben dentro, `next dev` recarga la página en bucle.
  - Las pruebas descartan los avisos `restart` del HMR de `next dev` (un servidor de desarrollo de larga
    duración puede emitirlos sin parar y recargar la página a mitad de prueba).
  - Las pantallas anteriores pueden seguir montadas pero ocultas (`cacheComponents`), por eso los
    campos se buscan con `filter({ visible: true })`.
- **Token del enlace (corrección):** `useTokenFragmento` lee el fragmento una sola vez y lo guarda en un
  ref antes de borrarlo de la URL. En Strict Mode el efecto se ejecutaba dos veces y la segunda ya no
  encontraba `#t=`, por lo que activar y restablecer mostraban "El enlace no es válido".
- **Protección de rutas:** `RutaProtegida` (cuenta: cualquier rol; admin: solo `ADMIN`, otro rol ve la
  pantalla 403). Es ayuda de usabilidad; la API decide.
- **Variable retirada:** `NEXT_PUBLIC_API_URL` ya no se usa (se eliminó la pantalla de estado del día 1).
