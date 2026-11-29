<!--
Sync Impact Report
==================
Cambio de versión: 1.0.0 → 1.1.0 (MINOR)
Fecha de la enmienda: 2026-11-29. Aprobada por el usuario para la spec 008 (pago con Mercado Pago).
Motivo: la spec 008 introduce una pasarela de pago (Checkout Pro, Sandbox) y un webhook de tercero.

Principios modificados:
  VII. Contratos de API explícitos — la idempotencia de crear pedido, validar pago y confirmar entrega
       sigue siendo obligatoria; `Idempotency-Key` aplica a las operaciones de nuestros clientes y los
       callbacks de terceros usan idempotencia equivalente por identificadores del proveedor
       (UNIQUE(mp_payment_id) y UNIQUE(x-request-id)).

Secciones modificadas:
  - Restricciones tecnológicas: fila "Pagos V1" (antes: Yape/Plin directos al repartidor; sin pasarela
    bancaria; ahora: pago único del pedido a la plataforma con Mercado Pago Checkout Pro, Sandbox en V1;
    el repartidor paga a cada puesto fuera del sistema y el sistema registra la liquidación, spec 009).

Secciones añadidas / eliminadas: ninguna.

Referencia: docs/arquitectura/adr/ADR-009-pasarela-mercado-pago.md.

Plantillas:
  ✅ .specify/templates/plan-template.md — línea VII del "Constitution Check" aclarada
  ✅ .specify/templates/spec-template.md — revisada; sin cambios necesarios
  ✅ .specify/templates/tasks-template.md — revisada; sin cambios necesarios
  ✅ CLAUDE.md — descripción del proyecto ajustada (pago a la plataforma; liquidación al repartidor)
  ⚠ docs/00-ficha-maestra/ficha-maestra.md (RB-06 a RB-08 y sección 7) — pendiente: tarea T083 de la spec 008

TODO diferidos: actualizar la ficha maestra (T083).
-->

<!--
Sync Impact Report
==================
Cambio de versión: (plantilla sin versión) → 1.0.0
Motivo: primera ratificación; se reemplazan todos los marcadores de la plantilla.

Principios definidos (nuevos):
  I. Desarrollo guiado por especificaciones (SDD) obligatorio
  II. Monolito modular con arquitectura limpia
  III. Backend como única puerta
  IV. PostgreSQL como fuente de verdad
  V. Redis solo como acelerador
  VI. Backend sin estado y escalable
  VII. Contratos de API explícitos
  VIII. Estados explícitos y auditados
  IX. Seguridad por defecto
  X. Dependencias externas desacopladas
  XI. Pruebas obligatorias
  XII. Móvil primero

Secciones añadidas:
  - Restricciones tecnológicas
  - Flujo de desarrollo y puertas de calidad
  - Gobernanza

Secciones eliminadas: ninguna.

Plantillas:
  ✅ .specify/templates/plan-template.md — "Constitution Check" con las puertas I–XII
  ✅ .specify/templates/tasks-template.md — las pruebas pasan a ser obligatorias (Principio XI)
  ✅ .specify/templates/spec-template.md — revisada; sin cambios necesarios
  ✅ .specify/templates/commands/*.md — no existe el directorio; nada que revisar
  ✅ CLAUDE.md — creado; remite a esta constitución
  ✅ README.md — revisado; sin referencias a principios que actualizar

TODO diferidos: ninguno.
-->

# Constitución de la Plataforma Multivendedor para un Mercado de Abastos

Este documento fija las reglas permanentes del proyecto. Complementa a
`docs/00-ficha-maestra/ficha-maestra.md` (qué se construye), `docs/00-ficha-maestra/arquitectura.md`
(cómo se estructura) y `docs/00-ficha-maestra/plan-30-dias.md` (cuándo se construye). Ante un conflicto,
prevalece esta constitución.

## Principios fundamentales

### I. Desarrollo guiado por especificaciones (SDD) obligatorio

- Ninguna funcionalidad se implementa sin `spec.md`, `plan.md` y `tasks.md` aprobados por el usuario.
- La especificación es la fuente de verdad. Si el código y la spec difieren, primero se corrige la
  spec (y el plan, si aplica) y después el código; nunca se deja la diferencia sin resolver.
- Cada spec se desarrolla en su propia rama con el formato `NNN-nombre` (ej. `004-inventario`).
- Si durante la implementación aparece algo no previsto, el trabajo se detiene, se actualizan spec
  y plan, y luego se continúa.

**Razón:** con un solo desarrollador y un agente de IA implementando, la spec es lo único que
garantiza que el resultado coincide con lo acordado y que el contexto sobrevive entre sesiones.

### II. Monolito modular con arquitectura limpia

- El backend es un único desplegable NestJS dividido en un módulo por contexto de negocio:
  `auth`, `market`, `catalog`, `inventory`, `orders`, `couriers`, `payments`, `delivery`,
  `incidents`, `notifications`, `ai`, `reports`, `audit`. Un módulo nuevo requiere enmienda
  o justificación en "Complexity Tracking" del plan.
- Cada módulo sigue arquitectura limpia en `apps/api/src/modules/<modulo>/`:
  - `domain/`: entidades, value objects, reglas RB y máquinas de estado. MUST NOT importar NestJS,
    ORM, clientes de BD, Redis ni ningún framework.
  - `application/`: casos de uso que orquestan el dominio a través de puertos (interfaces).
  - `infrastructure/`: repositorios PostgreSQL, adaptadores Redis, Storage y servicios externos;
    implementa los puertos.
  - `presentation/`: controladores REST, gateways WebSocket, DTOs y validación de entrada.
- Las dependencias apuntan hacia adentro: presentation → application → domain.
- Los módulos se comunican solo mediante su servicio público o eventos. Un módulo MUST NOT leer ni
  escribir tablas de otro módulo. Las dependencias entre módulos son explícitas y sin ciclos.

**Razón:** microservicios no aportan valor a la escala del piloto; un módulo bien aislado puede
extraerse como servicio cuando las métricas lo justifiquen.

### III. Backend como única puerta

- El frontend MUST NOT escribir directamente en la base de datos ni en Storage con credenciales
  privilegiadas; toda operación pasa por la API.
- Toda regla de negocio (precios, stock, estados, permisos, pagos) vive en el backend. El frontend
  puede repetir validaciones solo como ayuda de usabilidad, nunca como única defensa.

### IV. PostgreSQL como fuente de verdad

- Todo dato oficial (usuarios, puestos, productos, stock, pedidos, pagos, auditoría) vive en
  PostgreSQL (Supabase).
- La reserva de stock se hace con una actualización atómica condicional dentro de la transacción del
  pedido (`... WHERE disponible >= :cantidad`); 0 filas afectadas revierte la transacción. Sin
  sobreventa (RB-02, RB-03).
- La asignación de repartidor se confirma con una actualización condicional en PostgreSQL
  (`WHERE estado = 'DISPONIBLE'`). Sin doble asignación (RB-04).
- La BD actúa como red de seguridad con restricciones: `CHECK (disponible >= 0)`, claves foráneas,
  `UNIQUE` en códigos de pedido y equivalentes.
- Los cambios de esquema se hacen solo con migraciones versionadas en `supabase/migrations` (Supabase
  CLI). MUST NOT hacerse cambios manuales de esquema o datos en producción.

### V. Redis solo como acelerador

- Redis (Upstash) se usa únicamente para: caché del catálogo, reservas temporales con expiración,
  colas de trabajos (BullMQ), rate limiting y adaptador de WebSocket entre instancias.
- Ningún dato oficial vive solo en Redis. Si Redis se vacía o falla, el sistema MUST seguir siendo
  correcto (aunque más lento o con funciones degradadas): el catálogo se relee de PostgreSQL, las
  reservas se rehacen y PostgreSQL sigue impidiendo la doble asignación.

### VI. Backend sin estado y escalable

- La autenticación usa JWT; MUST NOT existir sesiones ni estado de usuario en memoria del proceso.
- Cualquier petición puede atenderse por cualquier instancia; el backend debe poder ejecutarse con N
  instancias detrás de un balanceador.
- El trabajo pesado (notificaciones, IA, expiraciones) se ejecuta en colas, fuera de la petición.
- Las conexiones a PostgreSQL usan el pooler de Supabase.

### VII. Contratos de API explícitos

- API REST versionada bajo `/api/v1`, documentada con OpenAPI/Swagger en `/api/docs`.
- La entrada se valida en el backend con esquemas compartidos desde `packages/shared`
  (`@mercado/shared`), que también contiene tipos y enums de estados comunes a web y api.
- Todos los errores usan el formato uniforme `{ statusCode, code, message, details? }`.
- Los eventos en tiempo real (pedido, repartidor, notificaciones) se emiten por WebSocket.
- Crear pedido, validar pago y confirmar entrega MUST ser idempotentes; un reintento nunca duplica la
  operación. Las operaciones iniciadas por nuestros clientes (web, apps) usan la cabecera
  `Idempotency-Key`. Los callbacks de terceros (p. ej. el webhook de Mercado Pago), que no pueden
  enviarla, usan idempotencia equivalente por los identificadores del proveedor: `UNIQUE(mp_payment_id)`
  y `UNIQUE(x-request-id)`.

### VIII. Estados explícitos y auditados

- Pedido, repartidor (operación) y verificación de repartidor son máquinas de estado definidas en el
  `domain` del módulo correspondiente, con los estados de la sección 7 de la ficha maestra.
- Toda transición se valida en el dominio; una transición no permitida se rechaza con error, nunca se
  aplica en silencio (ej. RB-08: no hay COMPRANDO sin PAGO_VALIDADO; RB-09: no hay EN_CAMINO con
  pendientes).
- Toda transición y toda operación crítica se registra en auditoría con quién, qué, cuándo y sobre
  qué entidad (RB-12).

### IX. Seguridad por defecto

- Los permisos se verifican en el backend por rol y por propiedad del recurso. Un comerciante solo
  accede a sus propios puestos y productos (RB-01); un acceso no autorizado responde **403**.
- Los documentos sensibles de repartidores (DNI, licencia, fotos de documentos) se guardan en buckets
  privados y solo se exponen al administrador mediante URLs firmadas de corta duración; nunca son
  públicos.
- Contraseñas con hash seguro. Los secretos viven solo en variables de entorno; `.env` está ignorado
  y solo se versiona `.env.example`.
- Rate limiting obligatorio en endpoints públicos y de autenticación.

### X. Dependencias externas desacopladas

- IA, notificaciones (correo/push) y futuros servicios (pagos, mapas, mensajería) se consumen solo a
  través de puertos con adaptadores en `infrastructure`.
- El fallo de un servicio externo MUST NOT bloquear el flujo principal de pedido, inventario o pago.
  Si la IA cae, el marketplace sigue funcionando con búsqueda y filtros convencionales.
- La IA no tiene autoridad: MUST NOT modificar precios, stock, estados de pedido, pagos ni datos
  administrativos. Su gasto tiene límite configurado.

### XI. Pruebas obligatorias

- Cada spec incluye como mínimo:
  - pruebas unitarias (Vitest) de sus reglas de negocio y máquinas de estado, sin base de datos;
  - pruebas de integración (Vitest + Supertest + BD de prueba) de sus endpoints críticos;
  - pruebas de permisos que comprueben el 403 para roles o propietarios no autorizados.
- Las specs que tocan stock o reserva de repartidor incluyen pruebas de concurrencia (RB-03, RB-04).
- Toda prueba que cubre una regla de negocio lleva su identificador en el nombre
  (ej. `"RB-03 no permite sobreventa con pedidos concurrentes"`).
- Las pruebas MUST NOT debilitarse, saltarse ni borrarse para conseguir que pasen.
- La CI (lint, build y test) MUST estar en verde para fusionar a `main`.

### XII. Móvil primero

- Toda pantalla MUST ser usable en celulares de 360–412 px de ancho, sin desplazamiento horizontal,
  antes de considerarse terminada. Escritorio y tablet son adaptaciones posteriores.

**Razón:** clientes y repartidores operan desde el celular dentro del mercado.

## Restricciones tecnológicas

| Elemento | Decisión vigente |
|---|---|
| Runtime y paquetes | Node.js 24, pnpm 11 con workspaces (`apps/web`, `apps/api`, `packages/shared`) |
| Lenguaje | TypeScript en modo estricto en todos los paquetes |
| Frontend | Next.js 16 (App Router) + Tailwind CSS, preparado como PWA |
| Backend | NestJS 12 |
| Calidad | Vitest; oxlint (api) y ESLint (web); Prettier |
| Pruebas adicionales | Supertest (integración), Playwright con perfil móvil (E2E), k6 (carga) |
| Base de datos y archivos | PostgreSQL y Storage en Supabase; migraciones con Supabase CLI |
| Caché y colas | Redis en Upstash; BullMQ para colas |
| Borde | Cloudflare (DNS, HTTPS/TLS, CDN) |
| Despliegue | Vercel (web), Render (api); CI en GitHub Actions |
| Pagos V1 | El cliente paga el pedido completo a la plataforma con Mercado Pago Checkout Pro (Sandbox en V1); el repartidor paga a cada puesto con Yape/Plin o efectivo fuera del sistema y el sistema registra la liquidación (Spec 009) |

- Sustituir cualquier elemento de esta tabla requiere un ADR en `docs/arquitectura/adr/` y una
  enmienda MINOR de esta constitución.
- La infraestructura usa planes gratuitos o de bajo costo y solo escala con métricas que lo
  justifiquen.

## Flujo de desarrollo y puertas de calidad

- Ciclo por spec: specify → clarify → plan → tasks → analyze → implement → test → converge →
  evidencia. `analyze` no debe reportar problemas críticos antes de implementar.
- La implementación avanza por fases de `tasks.md`; el agente se detiene al final de cada fase para
  revisión. Todo diff que toque autenticación, permisos, inventario, pagos o estados se revisa
  explícitamente.
- Commits convencionales con número de spec: `feat(004): reserva atómica de stock`.
- **Definición de terminado** de una spec:
  - todos los criterios de aceptación de `spec.md` comprobados uno por uno;
  - pruebas exigidas por el Principio XI presentes y en verde;
  - permisos verificados (403) y acciones críticas auditadas;
  - pantallas usables en 360–412 px;
  - CI en verde, PR fusionado, desplegado y funcionando en la URL pública;
  - evidencia registrada en `docs/evidencias/NNN.md`.

## Gobernanza

- Esta constitución prevalece sobre cualquier otra práctica, plan o instrucción de sesión. El
  "Constitution Check" de cada `plan.md` verifica los principios I–XII; toda excepción se justifica en
  "Complexity Tracking" del plan y la aprueba el usuario.
- **Enmiendas:** se proponen con `/speckit-constitution`, indicando qué cambia y por qué. Las que
  afectan a la arquitectura o al stack se acompañan de un ADR. El usuario aprueba la enmienda, se
  actualiza el Sync Impact Report y se propagan los cambios a las plantillas de `.specify/templates/`
  en el mismo commit (`docs: amend constitution to vX.Y.Z (...)`).
- **Versionado semántico:**
  - MAJOR: eliminar o redefinir un principio de forma incompatible.
  - MINOR: añadir un principio o sección, o ampliar materialmente una guía o el stack.
  - PATCH: aclaraciones, redacción o correcciones sin cambio de significado.
- **Cumplimiento:** cada revisión de PR y cada `/speckit-analyze` comprueban la conformidad con esta
  constitución. Al cerrar cada semana (domingo de convergencia) se revisa si alguna regla quedó
  obsoleta. La guía operativa para el agente vive en `CLAUDE.md`, que debe remitir a este documento.

**Versión**: 1.1.0 | **Ratificada**: 2026-10-10 | **Última enmienda**: 2026-11-29
