---
description: 'Lista de tareas de 008-pago-mercadopago'
---

# Tasks: Pago único del pedido con Mercado Pago, envío, expiración y reembolsos

**Input**: documentos de diseño en `specs/008-pago-mercadopago/` ([spec.md](spec.md), [plan.md](plan.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/openapi.yaml](contracts/openapi.yaml),
[quickstart.md](quickstart.md)).

**Tests**: obligatorias (constitución, principio XI). Unitarias de firma, estados y montos; integración de funciones
SQL y endpoints contra PostgreSQL y Redis reales con la pasarela simulada (`PasarelaMemoria`); `msw` solo para el
adaptador real; concurrencia contra la BD real; Playwright a 375 px hasta la redirección. Las pruebas se escriben
**antes** que el código que prueban y deben fallar primero. Cada prueba lleva el requisito en el nombre (`"FR-007 ..."`,
`"RB-01 ..."`, `"RB-03 ..."`, `"SC-002 ..."`). No se debilitan, saltan ni borran para que pasen.

**Organización**: tres bloques con punto de parada al final de cada uno (A: datos, funciones SQL, pasarela y API de
pago; B: reglas, expiración, reembolsos, visibilidad, límites y concurrencia; C: pantallas, e2e, producción y
evidencias). Dentro de un bloque, una fase por tema.

**Revisión**: el agente se detiene **por bloque** (A, B, C) y espera la revisión del usuario; los puntos de control de
las fases son comprobaciones, no paradas. Si algo falla o aparece algo no previsto, se detiene antes y propone el
cambio en spec/plan. Los bloques A y B tocan pagos, inventario, estados y permisos: su diff se revisa explícitamente
(CLAUDE.md, constitución). **Acciones sobre producción o remoto (`supabase db push`, registrar el webhook en el panel
de Mercado Pago, merge, despliegue, variables en Render) solo con aprobación expresa del usuario en el momento.**

## Bloques de implementación (agrupación de fases)

| Bloque                                   | Fases          | Qué deja funcionando                                                                                                                                                                                                                   |
| ---------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Datos, pasarela y API de pago**     | 1, 2, 3, 4, 5  | Contratos, entorno, migración con todas las funciones SQL, adaptador `PasarelaPagos`, verificación temprana (local, Supabase real en `ROLLBACK`, preferencia Sandbox), crear pedido con envío, pagar, webhook firmado y verificar-pago |
| **B. Reglas, reembolsos y concurrencia** | 6, 7, 8, 9, 10 | Expiración y `pg_cron`, reembolsos parciales/totales y reintento, visibilidad del comerciante y PENDIENTE→LISTO, matriz de pagos tardíos/duplicados, límites, RB-01, concurrencia                                                      |
| **C. Pantallas, e2e y producción**       | 11, 12, 13, 14 | Pantallas móviles de cliente, comerciante y admin, e2e a 375 px, prueba manual en producción con usuarios de prueba y evidencias                                                                                                       |

## Formato: `[ID] [P?] [Historia] Descripción`

- **[P]**: se puede hacer en paralelo (archivos distintos, sin dependencias pendientes).
- **[USn]**: historia de la spec (US1 pago único, US2 webhook seguro e idempotente, US3 expiración, US4 comerciante
  solo pagados, US5 reembolsos, US6 pantallas).

## Convenciones de rutas

- API: `apps/api/src/modules/payments/{domain,application,infrastructure,presentation}/`; cambios en
  `apps/api/src/modules/orders/…` solo en lo suyo (visibilidad, columnas de pago en el DTO, `MARCAR_LISTO`).
- Unitarias junto al código (`*.spec.ts`, `pnpm test`); integración en `apps/api/test/pagos-*.e2e-spec.ts`
  (`pnpm test:infra:up` y `pnpm --filter api test:e2e`). Playwright en `apps/web/e2e/`.
- Compartido: `packages/shared/src/{orders,payments}/`. Web: `apps/web/src/` (leer `apps/web/AGENTS.md` y la guía de
  `node_modules/next/dist/docs/` antes de tocarla).
- Se reutilizan sin copiar: `Transacciones`, `AUDIT_RECORDER`, `ErrorDominio`, `AppException`, `@Roles`,
  `LimitePorIp`/`LimitePorUsuario`, `ZodValidationPipe`, `UsuarioActual`, `ESQUEMA_ERROR`, `traducirErrorFuncion`
  (orders), `test/setup/{test-app,pedidos,pedidos-sql}.ts`, `RelojPrueba`.
- Entorno: Windows + PowerShell; los `.env` están ignorados; nunca secretos en el repo. Tras cambiar `packages/shared`
  se recompila con `pnpm --filter @mercado/shared build`.
- Migraciones solo en `supabase/migrations`; el SQL de funciones se añade a mano al archivo generado por
  `pnpm --filter api db:generate` (ADR-006).

---

# BLOQUE A — Datos, pasarela y API de pago

## Phase 1: Contratos compartidos (Bloque A)

**Propósito**: enums, esquemas, códigos de error y acciones de auditoría de `@mercado/shared`.

- [x] T001 [P] Ampliar `packages/shared/src/orders/enums.ts`: `EstadoPago` con los 7 valores (`NO_APLICA`, `PENDIENTE_PAGO`, `PAGADO`, `RECHAZADO_PAGO`, `EXPIRADO`, `REEMBOLSADO_PARCIAL`, `REEMBOLSADO`) y `ReglaPedido.PEDIDO_SIN_PAGAR`; actualizar los usos que dependan del tipo viejo.
- [x] T002 [P] Crear `packages/shared/src/payments/enums.ts` (`EstadoReembolso` SOLICITADO/COMPLETADO/FALLIDO, `TipoReembolso` SUBPEDIDO/ENVIO/TOTAL/DUPLICADO, `EstadoPagoProveedor`, `ResultadoPago`), `schemas.ts` (zod: `IniciarPagoRespuesta`, `VerificarPagoRespuesta`, `PagoPedido`, `Reembolso`, `ReembolsoAdmin`), `types.ts` y exportarlos desde `packages/shared/src/index.ts`.
- [x] T003 [P] Añadir a `packages/shared/src/errors.ts` los 4 códigos `PEDIDO_NO_PAGABLE` (409), `PEDIDO_EXPIRADO` (409), `PAGO_PROVEEDOR_NO_DISPONIBLE` (502), `FIRMA_WEBHOOK_INVALIDA` (401) en `CodigoError` y `ESTADO_HTTP_POR_CODIGO`.
- [x] T004 [P] Añadir 14 acciones a `packages/shared/src/audit/acciones.ts` (48 → 62): `PAGO_PREFERENCIA_CREADA`, `PAGO_PENDIENTE`, `PAGO_APROBADO`, `PAGO_RECHAZADO`, `PAGO_INCIDENCIA`, `PAGO_DUPLICADO`, `PAGO_TARDIO`, `PEDIDO_EXPIRADO`, `PEDIDO_CANCELADO_SIN_PAGO`, `REEMBOLSO_SOLICITADO`, `REEMBOLSO_COMPLETADO`, `REEMBOLSO_FALLIDO`, `REEMBOLSO_REINTENTADO`, `WEBHOOK_FIRMA_INVALIDA`.
- [x] T005 [P] Ampliar `PedidoDto`/esquemas de pedido en `packages/shared/src/orders/{schemas,types}.ts` con `shippingCents`, `paymentStatus` (7 valores) y `paymentExpiresAt`; pruebas en `packages/shared/src/orders/schemas.spec.ts`.
- [x] T006 Declarar los `details` de las 14 acciones en `apps/api/src/modules/audit/domain/detalles-por-accion.ts` (solo ids, montos en céntimos, estados y códigos; sin token, secreto, firma ni datos del pagador) y probarlos en `apps/api/src/modules/audit/domain/detalles-por-accion.spec.ts` (forma válida, rechazo de campos extra).
- [x] T007 Recompilar `packages/shared` y comprobar `pnpm --filter api typecheck`.
- [x] T007c **Al inicio del Bloque A** (decisión del usuario): instalar `mercadopago@3.6.2` y `msw@^2` (ver T016) y escribir una prueba mínima `apps/api/src/modules/payments/infrastructure/msw-sdk.spec.ts` que demuestre que `msw` intercepta una llamada real del SDK (p. ej. `new Payment(...).get`) sin red; si no la intercepta, usar `nock` y anotarlo en `research.md` antes de seguir.
- [x] T007a **PUERTA PREVIA — HECHA (2026-11-29, aprobada por el usuario)**: enmienda MINOR 1.1.0 de la constitución vía `/speckit-constitution`: fila "Pagos V1" (pago del pedido completo a la plataforma con Mercado Pago Checkout Pro, Sandbox en V1; el repartidor paga a cada puesto fuera del sistema y el sistema registra la liquidación, Spec 009) y principio VII (`Idempotency-Key` en operaciones de nuestros clientes; callbacks de terceros con idempotencia equivalente por `UNIQUE(mp_payment_id)` y `UNIQUE(x-request-id)`). Sync Impact Report y plantilla del plan actualizados.
- [x] T007b ADR hecho: `docs/arquitectura/adr/ADR-009-pasarela-mercado-pago.md` (la carpeta de ADR del proyecto es `docs/arquitectura/adr/`): contexto, decisión, alternativas descartadas (split 1:1 con OAuth, split 1:N no accesible, pago contra entrega, Bricks/Checkout API/Orders) y consecuencias.

**Punto de control (Fase 1)**: `pnpm build` y `pnpm test` en verde.

---

## Phase 2: Entorno y puerto de pasarela (Bloque A)

**Propósito**: variables de entorno con fail-fast, dominio puro de pagos y el puerto `PasarelaPagos`.

- [x] T008 [P] Pruebas en `apps/api/src/config/env.schema.spec.ts` (**primero**): con `MP_MODO=sandbox` faltan `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_NOTIFICATION_URL` o `FRONT_URL_PAGO_RESULTADO` → error que nombra la variable y **no** su valor; por defecto `MP_MODO=deshabilitado`, con `NODE_ENV=production` y `MP_MODO=deshabilitado` el arranque **falla** (fail fast; en desarrollo y pruebas se permite), `PAGO_EXPIRACION_MIN=30` (mín. 5), `ENVIO_TARIFA_FIJA=5.00` → 500 céntimos, `PLATAFORMA_COMISION_PCT=0` (0–100), `PAGOS_RL_WEBHOOK`/`PAGOS_RL_USUARIO`; en producción `MP_MODO` debe ser `sandbox` y `MP_NOTIFICATION_URL` exige `https`.
- [x] T009 Implementar las variables en `apps/api/src/config/env.schema.ts` y documentarlas en `apps/api/.env.example` (solo nombres y valores de ejemplo, sin secretos); añadir `MP_*` a la lista de redacción de `apps/api/src/common/redact.ts` y probarlo en `apps/api/src/common/redact.spec.ts` (el token no aparece en logs).
- [x] T010 [P] Pruebas (**primero**) en `apps/api/src/modules/payments/domain/firma-webhook.spec.ts` (`"FR-006 ..."`): firma válida; `ts` alterado; secreto incorrecto; `request-id` alterado; `data.id` siempre se normaliza a minúsculas (decisión del usuario; los numéricos no cambian); cabecera ausente o con forma inválida; `v1` de distinta longitud sin lanzar; `ts` con más de 10 min de antigüedad rechazado.
- [x] T011 Implementar `apps/api/src/modules/payments/domain/firma-webhook.ts`: construye el manifiesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`, HMAC-SHA256 hex con `MP_WEBHOOK_SECRET` y compara con `crypto.timingSafeEqual`; sin NestJS ni BD (research R4).
- [x] T012 [P] Pruebas (**primero**) y dominio en `apps/api/src/modules/payments/domain/monto.spec.ts` y `monto.ts`: céntimos ↔ decimal de 2 cifras sin errores de coma flotante, `calcularComision(subtotal, pct)` con redondeo, `settlement = subtotal − comisión`, total = Σ subtotales + envío (`"FR-002 ..."`, `"FR-004 ..."`).
- [x] T013 [P] Pruebas (**primero**) y dominio en `apps/api/src/modules/payments/domain/estado-pago.spec.ts` y `estado-pago.ts` (`"FR-005 ..."`): tabla exhaustiva de transiciones de la máquina de [data-model.md](data-model.md) (válidas e inválidas) y `estado-reembolso.ts` con la suya; funciones puras `decidirPago(estadoPedido, pago, ahora, venceEn)` que implementan la matriz de research R5.
- [x] T014 Definir los puertos en `apps/api/src/modules/payments/application/ports/pasarela-pagos.ts` (`PasarelaPagos`: `crearPreferencia`, `obtenerPago`, `buscarPagosPorReferencia`, `reembolsar`; tipos `DatosPreferencia`, `PagoProveedor`, símbolo `PASARELA_PAGOS`) y `pagos.repository.ts` (llamadas a las funciones SQL).
- [x] T015 [P] Implementar `apps/api/src/modules/payments/infrastructure/pasarela-memoria.ts` (doble para pruebas: guarda preferencias y pagos programables por la prueba, registra reembolsos y soporta fallo/lentitud inyectados) y `pasarela-deshabilitada.ts` (lanza `PAGO_PROVEEDOR_NO_DISPONIBLE`); añadir `apps/api/test/setup/pagos.ts` con el helper que inyecta `PasarelaMemoria` en `test-app.ts` (mismo patrón que `ALMACEN_IMAGENES`).
- [x] T016 Añadir `mercadopago@3.6.2` a `apps/api/package.json` y `msw@^2` como dependencia de desarrollo; `pnpm install`. Confirmar en el código instalado qué transporte HTTP usa el SDK y cómo se fija el tiempo máximo (resuelve el **[por verificar]** de research R2/R9); si `msw` no lo intercepta, cambiar a `nock` y anotarlo en `research.md`.
- [x] T017 Pruebas (**primero**) en `apps/api/src/modules/payments/infrastructure/mercadopago-pasarela.spec.ts` con `msw`: la preferencia lleva un ítem por subpedido (título "Puesto <código> – <n> productos") más "Envío", `external_reference` = id del pedido, `notification_url`, `back_urls`, `auto_return=approved`, `expires=true` y `expiration_date_to`; montos decimales correctos; `obtenerPago` y `buscarPagosPorReferencia` mapean estado, moneda, monto y `date_approved`; `reembolsar` envía `amount` y `X-Idempotency-Key`; tiempo máximo de 10 s y errores del proveedor → `PAGO_PROVEEDOR_NO_DISPONIBLE`; el access token nunca aparece en el error.
- [x] T018 Implementar `apps/api/src/modules/payments/infrastructure/mercadopago-pasarela.ts` con el SDK (`"FR-003 ..."`) y registrar `PASARELA_PAGOS` por `MP_MODO` en `apps/api/src/modules/payments/payments.module.ts`.
- [x] T019 Prueba de arquitectura en `apps/api/test/arquitectura.spec.ts`: `payments/domain` sin imports de NestJS, Drizzle, Redis ni del SDK; `mercadopago` solo en `payments/infrastructure`; `payments` no importa `orders` ni tablas ajenas.

**Punto de control (Fase 2)**: `pnpm lint`, `pnpm test` y `pnpm --filter api typecheck` en verde.

---

## Phase 3: Migración y funciones SQL (Bloque A)

**Propósito**: una sola migración con tablas, columnas, `CHECK`, funciones y privilegios (research R3; [data-model.md](data-model.md)). Primero las pruebas de esquema y de funciones; después el SQL.

- [x] T020 Pruebas de esquema en `apps/api/test/pagos-esquema.e2e-spec.ts` (**primero**; patrón de `pedidos-esquema.e2e-spec.ts`): columnas nuevas de `orders` y `sub_orders`; `CHECK` de `payment_status` (7 valores), de envío, de expiración coherente y `sub_orders_reason_por_estado` (RECHAZADO exige motivo, CANCELADO puede llevarlo, otros no); `UNIQUE` de `payments.mp_payment_id`, de `webhook_events.request_id`, de `refunds.idempotency_key` y los índices parciales (un reembolso `SUBPEDIDO` por subpedido, uno `ENVIO` y uno `TOTAL` por pedido, un pago `APLICADO` por pedido); `refunds.mp_refund_id` obligatorio con `COMPLETADO`; `audit_log_action_valida` acepta las 62 acciones y rechaza otra; los pedidos existentes quedan `NO_APLICA` con `shipping_cents = 0`.
- [x] T021 Escribir el esquema Drizzle en `apps/api/src/modules/payments/infrastructure/schema.ts` (`payments`, `webhook_events`, `refunds`) y ampliar `apps/api/src/modules/orders/infrastructure/schema.ts` (columnas de `orders` y `sub_orders`); exportar en `apps/api/src/database/schema/index.ts`; generar el borrador con `pnpm --filter api db:generate` → `supabase/migrations/<timestamp>_pago_mercadopago.sql` (nombre `pago_mercadopago`).
- [x] T022 Completar a mano la migración (parte 1: datos): relleno de pedidos existentes (`shipping_cents = 0`, `settlement_cents = subtotal_cents`), `DROP` + `ADD` de `orders_payment_status_valido` y de `sub_orders_reason_solo_rechazo` → `sub_orders_reason_por_estado`, índice parcial `orders_por_expirar_idx`, y `DROP CONSTRAINT audit_log_action_valida` + `ADD` con la lista **completa** de 62 acciones (las 48 de `20261115215330_marketplace_pedidos.sql` + 14); RLS habilitado en las 3 tablas nuevas.
- [x] T023 [P] Pruebas SQL de `crear_pedido` v2 en `apps/api/test/pagos-crear-sql.e2e-spec.ts` (**primero**; helper `test/setup/pedidos-sql.ts`): con pago habilitado el pedido nace `PENDIENTE_PAGO` con `shipping_cents`, `payment_expires_at = created_at + expira_min`, total = Σ + envío, comisión y `settlement_cents` por subpedido; con pago deshabilitado nace `NO_APLICA` sin envío; idempotencia y RB-03 siguen intactos (`"RB-03 ..."`, `"FR-001 ..."`, `"FR-002 ..."`, `"FR-004 ..."`).
- [x] T024 Migración (parte 2): `DROP FUNCTION` de la firma anterior de `crear_pedido` y `CREATE FUNCTION crear_pedido(cliente, clave, items, ctx, envio_cents, expira_min, comision_pct, con_pago)` copiando la lógica de la 005 y añadiendo envío, estado inicial, expiración y comisión; auditar con las mismas acciones. Si `con_pago` es verdadero, llama primero a `expirar_pedidos_no_pagados(200)` (respaldo sin `pg_cron`, SC-004; la función se define en T026, en el mismo archivo).
- [x] T025 [P] Pruebas SQL de `preparar_pago`, `registrar_preferencia`, `registrar_evento_webhook` y `marcar_evento_procesado` en `apps/api/test/pagos-preparar-sql.e2e-spec.ts` (**primero**): pedido ajeno o inexistente → `NO_ENCONTRADO`; pedido pagado → `PEDIDO_NO_PAGABLE`; vencido → expira y `PEDIDO_EXPIRADO`; `RECHAZADO_PAGO` sigue pagable; la preferencia guardada primero gana; evento repetido → `nuevo = false`.
- [x] T026 Migración (parte 3): `preparar_pago`, `registrar_preferencia`, `registrar_evento_webhook`, `marcar_evento_procesado` con `FOR UPDATE` sobre `orders` y errores `P0001` con `DETAIL` JSON; `expirar_pedido` (interna: subpedidos `CANCELADO` con motivo, stock devuelto con `inventario_devolver`, pedido `EXPIRADO`, auditoría `PEDIDO_EXPIRADO`) y `expirar_pedidos_no_pagados()` (`FOR UPDATE SKIP LOCKED`, devuelve el número de pedidos) con actor `NULL`; `cancelar_pedido_no_pagado` (motivo "Cancelado por el cliente", auditoría `PEDIDO_CANCELADO_SIN_PAGO`).
- [x] T027 [P] Pruebas SQL de `registrar_pago` en `apps/api/test/pagos-registrar-sql.e2e-spec.ts` (**primero**): una prueba por celda de la matriz de research R5 (aprobado/rechazado/pendiente × `PENDIENTE_PAGO`, vencido sin barrer, `EXPIRADO`, `PAGADO`, `REEMBOLSADO`, `NO_APLICA`; monto, moneda y referencia incorrectos → `INCIDENCIA` sin cambio de estado); el mismo `mp_payment_id` dos veces → sin efecto (`"FR-007 ..."`, `"FR-008 ..."`, `"FR-009 ..."`).
- [x] T028 Migración (parte 4): `registrar_pago` aplicando la matriz con `FOR UPDATE` (guarda/actualiza `payments` una sola vez, auditoría `PAGO_APROBADO`/`PAGO_RECHAZADO`/`PAGO_PENDIENTE`/`PAGO_INCIDENCIA`/`PAGO_DUPLICADO`/`PAGO_TARDIO`, crea el reembolso `SOLICITADO` de pagos duplicados y tardíos y devuelve su id).
- [x] T029 [P] Pruebas SQL de reembolsos en `apps/api/test/pagos-reembolsos-sql.e2e-spec.ts` (**primero**): `cambiar_estado_subpedido` v2 crea el reembolso `SOLICITADO` del subtotal en la misma transacción, y el de envío cuando el último subpedido vivo queda sin efecto; `completar_reembolso` → `REEMBOLSADO_PARCIAL` o `REEMBOLSADO`; `fallar_reembolso` → `FALLIDO` con código sanitizado y `attempts + 1`; `reintentar_reembolso` solo desde `FALLIDO` o `SOLICITADO` viejo; la suma de reembolsos nunca excede el pago (`REEMBOLSO_EXCEDE_PAGO`); pedido `NO_APLICA` no genera reembolsos (`"FR-014 ..."`, `"FR-015 ..."`, `"FR-016 ..."`).
- [x] T030 Migración (parte 5): `cambiar_estado_subpedido` v2 (misma firma): PENDIENTE→LISTO directo, rechazo desde ACEPTADO, visibilidad del comerciante por `payment_status IN ('PAGADO','REEMBOLSADO_PARCIAL','NO_APLICA')` **dentro** del bloqueo, cancelación del cliente solo con pedido pagado (si no, `OPERACION_NO_PERMITIDA` regla `PEDIDO_SIN_PAGAR`), creación de reembolsos y retorno de `reembolsos: [ids]`; más `completar_reembolso`, `fallar_reembolso`, `reintentar_reembolso` (solo admin).
- [x] T031 Migración (parte 6, privilegios): `REVOKE ALL … FROM PUBLIC` de todas las funciones nuevas o reemplazadas; bloque `DO` que revoca de `anon` y `authenticated` si existen y concede `EXECUTE` solo a `service_role` (patrón de la 005); `COMMENT ON FUNCTION` de cada una.
- [x] T032 Aplicar con `pnpm --filter api db:migrate-local` y ejecutar T020, T023, T025, T027 y T029 hasta que pasen; ejecutar `pnpm --filter api test:e2e` completo para comprobar que la 005 no se rompió (los tests de pedidos que dependían de `payment_status = 'NO_APLICA'` o de la firma de `crear_pedido` se **adaptan al contrato nuevo**, nunca se debilitan; anotar cuáles en el traspaso).
- [x] T033 Ampliar la prueba de equivalencia de transiciones (`apps/api/src/modules/orders/domain/transiciones.spec.ts` y `apps/api/test/pedidos-transiciones.e2e-spec.ts`) con las transiciones nuevas (PENDIENTE→LISTO, ACEPTADO→RECHAZADO) y actualizar `apps/api/src/modules/orders/domain/transiciones.ts` para que dominio y función SQL coincidan; probar también la equivalencia de `estado-pago.ts` con las funciones (`"FR-005 ..."`).

**Punto de control (Fase 3)**: migración aplicada en local, pruebas de esquema y de funciones en verde, privilegios comprobados (`anon`/`authenticated` sin `EXECUTE` cuando los roles existan).

---

## Phase 4: Verificación temprana en Supabase real y Sandbox (Bloque A)

**Propósito**: comprobar contra el servicio real, sin aplicar nada en remoto, antes de construir los endpoints.

- [x] T034 Crear `apps/api/src/scripts/verificar-pagos.ts` y el script `pagos:verificar` en `apps/api/package.json` (patrón de `verificar-pedidos.ts`): contra la **BD local de Docker** (`DATABASE_URL` del `.env`), aplica `supabase/migrations/*` en una base temporal, ejercita `crear_pedido` v2, `registrar_pago`, `expirar_pedidos_no_pagados`, un reembolso, comprueba privilegios (`anon`/`authenticated` sin `EXECUTE` cuando existan), el `CHECK` de 62 acciones y que la migración de cron se aplica sin `pg_cron`. **No se conecta a Supabase remoto** (decisión del usuario: no hay `SUPABASE_DB_URL`).
- [x] T035 **Acción del usuario — HECHA**: `MP_MODO`, `MP_ACCESS_TOKEN` y `MP_WEBHOOK_SECRET` están en `apps/api/.env` (ignorado; el agente no los imprime ni los sube). `SUPABASE_DB_URL` **no se necesita**. `pg_cron` lo habilita el usuario en el dashboard de Supabase; la migración de cron sigue condicionada a que la extensión exista.
- [x] T036 Ejecutar `pnpm --filter api pagos:verificar` (local) y registrar el resultado (comprobaciones correctas, versión de PostgreSQL) en `docs/evidencias/008.md` (sección "T036"). La disponibilidad de `pg_cron` en Supabase no se consulta desde aquí: la comprobará la migración condicionada al aplicarla (T079).
- [x] T037 Añadir al script de T034 un modo `--preferencia` que, con el access token de prueba de `apps/api/.env`, crea **una preferencia real en Sandbox** (1 puesto + envío, referencia temporal, sin pagarla) con `MercadoPagoPasarela`, imprime `id`, `init_point` y `sandbox_init_point` (nunca el token) y confirma el formato de la URL. Ejecutarlo y anexar el resultado a `docs/evidencias/008.md`.
- [ ] T038 Con la preferencia de T037 comprobar manualmente con el comprador de prueba que `sandbox_init_point` abre el pago, y anotar qué transporte y qué `data.id` (¿numérico?) devuelve una notificación de prueba del panel; resolver con ello los **[por verificar en T-A]** de `research.md` (minúsculas de `data.id`, tiempo máximo del SDK) y actualizar `research.md`.

**Punto de control (Fase 4)**: `pagos:verificar` con todas las comprobaciones correctas y una preferencia Sandbox creada; si algo falla, detenerse y proponer el cambio en spec/plan.

---

## Phase 5: Historia 1 y 2 — Pagar, webhook firmado y verificar-pago, por API (Prioridad: P1) (Bloque A)

**Meta**: el cliente crea el pedido, obtiene la dirección de pago y el pedido queda `PAGADO` con el webhook o con la verificación; el aviso es seguro e idempotente.

**Prueba independiente**: con la pasarela simulada, crear un pedido de 2 puestos, `POST /orders/:id/pagar`, simular un pago aprobado, llamar al webhook firmado o a `verificar-pago` y comprobar `PAGADO` una sola vez.

### Pruebas (primero)

- [x] T039 [P] [US1] `apps/api/test/pagos-crear.e2e-spec.ts`: `POST /orders` con `MP_MODO=sandbox` crea el pedido `PENDIENTE_PAGO` con envío 5,00, total correcto y `paymentExpiresAt`; con `deshabilitado` el flujo de la 005 queda igual (`NO_APLICA`); la respuesta incluye los campos de pago (`"FR-001 ..."`, `"FR-002 ..."`, `"FR-019 ..."`).
- [x] T040 [P] [US1] `apps/api/test/pagos-pagar.e2e-spec.ts`: `POST /orders/:id/pagar` devuelve `urlPago` y `expiraEn`; una segunda llamada reutiliza la misma preferencia (la pasarela recibe una sola creación, `"FR-003 ..."`); pedido ajeno e inexistente → 404 idénticos; pedido pagado → `PEDIDO_NO_PAGABLE`; pedido vencido → `PEDIDO_EXPIRADO`; el proveedor caído o lento (> 10 s) → 502 `PAGO_PROVEEDOR_NO_DISPONIBLE` y el pedido sigue pagable; solo rol `CLIENTE` (403 para otros).
- [x] T041 [P] [US2] `apps/api/test/pagos-webhook.e2e-spec.ts`: firma inválida (secreto, `ts`, `request-id`, sin cabeceras) → 401 `FIRMA_WEBHOOK_INVALIDA` sin efectos y con auditoría `WEBHOOK_FIRMA_INVALIDA`; aviso válido de pago aprobado → pedido `PAGADO` con 200; el mismo aviso repetido → 200 sin cambios (`webhook_events` una fila, un solo `payments`); el cuerpo falso no se usa (el pago se consulta a la pasarela: cuerpo dice "approved" y la pasarela "rejected" → `RECHAZADO_PAGO`); monto, moneda o referencia incorrectos → no se marca pagado y se audita `PAGO_INCIDENCIA`; tipo distinto de `payment` → 200 sin efecto; proveedor caído → 502 y el evento queda sin procesar y se reprocesa en el reintento (`"FR-006 ..."`, `"FR-007 ..."`, `"FR-008 ..."`, `"SC-002 ..."`, `"SC-006 ..."`).
- [x] T042 [P] [US2] `apps/api/test/pagos-verificar.e2e-spec.ts`: `POST /orders/:id/verificar-pago` busca por referencia y aplica la misma lógica (pedido `PAGADO` sin webhook, `"SC-001 ..."`); sin pagos → estado sin cambio; pago `pending` → `pagoEnProceso = true`; llamar dos veces es inocuo; pedido ajeno → 404; proveedor caído → 502 (`"FR-010 ..."`).
- [x] T043 [P] [US1] `apps/api/test/pagos-pedido-pago.e2e-spec.ts`: `GET /orders/:id/pago` devuelve estado, total, envío, expiración y reembolsos del pedido propio; ajeno → 404 (`"FR-020 ..."`).

### Implementación

- [x] T044 [US1] Adaptar `apps/api/src/modules/orders/infrastructure/drizzle-pedidos.repository.ts`, `application/ports/pedidos.repository.ts` y `application/pedidos/pedidos.use-cases.ts` para pasar a `crear_pedido` v2 la tarifa, la expiración, la comisión y el modo de pago desde la configuración (`ENVIO_TARIFA_FIJA`, `PAGO_EXPIRACION_MIN`, `PLATAFORMA_COMISION_PCT`, `MP_MODO`); exponer `shippingCents`, `paymentStatus` y `paymentExpiresAt` en `apps/api/src/modules/orders/domain/tipos.ts` y `presentation/dto.ts`.
- [x] T045 [US1] Implementar `apps/api/src/modules/payments/infrastructure/errores-funciones.ts` (traduce las excepciones `P0001` de las funciones de pago a `ErrorDominio`, sin filtrar texto de PostgreSQL) con su prueba `errores-funciones.spec.ts`, y `drizzle-pagos.repository.ts` (llamadas a las funciones SQL con `Transacciones`).
- [x] T046 [US1] Casos de uso en `apps/api/src/modules/payments/application/`: `preparar-pago.use-case.ts` (llama `preparar_pago`; si no hay preferencia, arma `DatosPreferencia` con un ítem por subpedido "Puesto <código> – <n> productos" y el ítem "Envío", llama a la pasarela con tiempo máximo de 10 s y guarda con `registrar_preferencia`; audita `PAGO_PREFERENCIA_CREADA`) y `ver-pago-pedido.use-case.ts`.
- [x] T047 [US2] `procesar-webhook.use-case.ts` y `verificar-pago.use-case.ts` en `apps/api/src/modules/payments/application/`: compartir `aplicar-pago.ts` (consulta del pago a la pasarela, validación de referencia/moneda/monto, `registrar_pago`, y tras el commit ejecuta los reembolsos devueltos con `ejecutar-reembolsos.use-case.ts`, que se crea **aquí** en su versión básica —llamar a `reembolsar` y a `completar_reembolso`/`fallar_reembolso`— y se prueba a fondo en T055/T056); el webhook registra el evento (`registrar_evento_webhook`), valida la firma con `firma-webhook.ts` y marca el evento procesado.
- [x] T048 [US1] Controladores en `apps/api/src/modules/payments/presentation/`: `order-payments.controller.ts` (`POST /orders/:id/pagar`, `POST /orders/:id/verificar-pago`, `GET /orders/:id/pago`, solo `CLIENTE`) y `payments-webhook.controller.ts` (`POST /payments/webhook`, público, sin guard de sesión, lee `x-signature`, `x-request-id` y `data.id` de la query; responde 200, 401 o 502), con `dto.ts` y OpenAPI conforme a [contracts/openapi.yaml](contracts/openapi.yaml); declarar la ruta pública en la prueba de rutas (`apps/api/test/rutas-declaradas.e2e-spec.ts`).
- [x] T049 [US1] Registrar `PaymentsModule` en `apps/api/src/app.module.ts` (importa `AuthModule` para los guards y `ConfigModule`); ejecutar T039–T043 hasta que pasen y `pnpm lint` y `pnpm build` en verde.

**Punto de control (Fase 5)**: un pedido multivendedor llega a `PAGADO` por webhook y por verificar-pago con la pasarela simulada, una sola vez.

---

## ⛔ PARADA DEL BLOQUE A

Resumir lo hecho (incluidas las pruebas de la 005 adaptadas, el resultado de `pagos:verificar`, la disponibilidad de `pg_cron` y la preferencia Sandbox), mostrar el diff de la migración y de las funciones SQL y **esperar la revisión del usuario** antes de seguir. No ejecutar `supabase db push`.

---

# BLOQUE B — Reglas, reembolsos y concurrencia

> **Nota (Bloque B):** las pruebas se consolidaron en menos archivos: `pagos-expiracion` (T050, T053), `pagos-pagar` y `pagos-funciones-sql` (T051), `pagos-reembolsos` (T055, T059), `pagos-visibilidad` (T060), `pagos-matriz` (T063), `pagos-limites-rb01` (T064, T065) y `pagos-concurrencia` (T067). La auditoría de reembolsos (T059) se valida con `validarDetalles` en `pagos-funciones-sql`.

## Phase 6: Historia 3 — Expiración y cancelación de pedidos sin pagar (Prioridad: P1) (Bloque B)

**Meta**: un pedido sin pagar no retiene stock más de 35 min; el cliente puede cancelarlo; el barrido se programa con `pg_cron` donde exista.

**Prueba independiente**: crear un pedido, adelantar `payment_expires_at` y llamar a `expirar_pedidos_no_pagados()`: pedido `EXPIRADO`, subpedidos `CANCELADO` con "Pago no realizado", stock devuelto.

- [x] T050 [P] [US3] `apps/api/test/pagos-expiracion.e2e-spec.ts` (**primero**): `crear_pedido` v2 libera el stock de un pedido vencido antes de reservar (respaldo sin `pg_cron`: un comprador que choca con stock retenido por un abandonado lo consigue); barrido por llamada directa a `expirar_pedidos_no_pagados()` con `payment_expires_at` adelantado (`PENDIENTE_PAGO` y `RECHAZADO_PAGO` expiran; `PAGADO` y vigentes no); stock devuelto con `stock_movements` y auditoría `PEDIDO_EXPIRADO`; dos barridos seguidos no devuelven el stock dos veces; el barrido no bloquea a otra transacción (`SKIP LOCKED`); expiración perezosa al `GET /orders/:id/pago`, al pagar y al verificar; `POST /orders/:id/pagar` en un pedido vencido → `PEDIDO_EXPIRADO` (`"FR-011 ..."`, `"SC-004 ..."`).
- [x] T051 [P] [US3] `apps/api/test/pagos-cancelar.e2e-spec.ts` (**primero**): `POST /orders/:id/cancelar` deja `EXPIRADO` con subpedidos `CANCELADO` y motivo "Cancelado por el cliente", stock devuelto y **sin** reembolso; pedido pagado → `PEDIDO_NO_PAGABLE`; ajeno → 404; un pago aprobado posterior → reembolso total y `REEMBOLSADO` (`"FR-022 ..."`).
- [x] T052 [US3] Implementar `cancelar-pedido-no-pagado.use-case.ts` y la ruta `POST /orders/:id/cancelar` en `order-payments.controller.ts`; llamar a la expiración perezosa desde `preparar-pago`, `ver-pago-pedido`, `verificar-pago` y desde el detalle de pedido del cliente (`GET /me/orders/:orderId` en `apps/api/src/modules/orders/…`, por una función SQL de solo lectura que expira si procede).
- [x] T053 [US3] Crear la migración **aparte y condicionada** `supabase/migrations/<timestamp>_pago_cron.sql`: bloque `DO` que solo si `pg_cron` está en `pg_available_extensions` hace `CREATE EXTENSION IF NOT EXISTS pg_cron` y `cron.schedule('expirar-pedidos-no-pagados', '*/5 * * * *', 'select public.expirar_pedidos_no_pagados()')`; si no está, `RAISE NOTICE` y no hace nada. La misma migración agenda (solo con `pg_cron`) un segundo job `purgar-webhook-events` diario (`0 3 * * *`) que ejecuta `delete from public.webhook_events where received_at < now() - interval '30 days'`. Prueba en `apps/api/test/pagos-cron.e2e-spec.ts`: en el Docker local (sin `pg_cron`) la migración se aplica sin error y sin objetos de cron; repetirla es inocuo.
- [x] T054 [US3] Ejecutar T050–T051 y T053 hasta que pasen; `pnpm --filter api test:e2e` completo.

**Punto de control (Fase 6)**: expiración y cancelación verificadas por llamada directa y por vía perezosa.

---

## Phase 7: Historia 5 — Reembolsos automáticos y reintento (Prioridad: P2) (Bloque B)

**Meta**: rechazar o cancelar un subpedido pagado devuelve el dinero correcto; los fallos se ven y se reintentan sin duplicar.

**Prueba independiente**: pagar un pedido de 2 puestos, rechazar uno (reembolso del subtotal) y el otro (reembolso del envío, pedido `REEMBOLSADO`).

- [x] T055 [P] [US5] `apps/api/test/pagos-reembolsos.e2e-spec.ts` (**primero**; pasarela simulada): rechazar un subpedido pagado → reembolso por el subtotal exacto, `X-Idempotency-Key` estable, `COMPLETADO` y pedido `REEMBOLSADO_PARCIAL`; rechazar el último → reembolso del envío y pedido `REEMBOLSADO`; cancelar del cliente desde PENDIENTE igual; reembolso de pago duplicado y de pago tardío; fallo de la pasarela → `FALLIDO` visible en `GET /admin/refunds` y el pedido sigue `PAGADO`; `POST /admin/refunds/:id/reintentar` usa la misma clave y completa sin duplicar; un `COMPLETADO` no se reintenta (409); si el proceso muere entre el commit y la llamada, un `SOLICITADO` de más de 2 min se puede reintentar; pedido `NO_APLICA` no genera reembolsos; solo `ADMIN` reintenta (`"FR-014 ..."`, `"FR-015 ..."`, `"FR-016 ..."`, `"SC-005 ..."`, `"SC-007 ..."`).
- [x] T056 [US5] Completar `ejecutar-reembolsos.use-case.ts` (creado en T047) en `apps/api/src/modules/payments/application/`: dado un conjunto de reembolsos `SOLICITADO`, llama a `PasarelaPagos.reembolsar` con su clave estable y monto, y luego `completar_reembolso` o `fallar_reembolso` (código sanitizado; nunca texto del proveedor); un fallo del proveedor no deshace el rechazo/cancelación del subpedido (principio X).
- [x] T057 [US5] Integrar la ejecución tras el commit en los flujos de `cambiar_estado_subpedido` v2: `CambiarEstadoComercianteUseCase` y `CancelarSubpedidoUseCase` (en `apps/api/src/modules/orders/application/pedidos/pedidos.use-cases.ts`) reciben `reembolsos: [ids]` y llaman a un puerto `EjecutorReembolsos` implementado por `payments` (decisión: `OrdersModule` importa `PaymentsModule`, que exporta `EjecutarReembolsosUseCase`; `payments` no importa `orders`, sin ciclos; ajustar la prueba de arquitectura de T019).
- [x] T058 [US5] `reintentar-reembolso.use-case.ts` y `apps/api/src/modules/payments/presentation/admin-refunds.controller.ts` (`GET /admin/refunds?estado=`, `POST /admin/refunds/:id/reintentar`, solo `ADMIN`; por defecto lista FALLIDOS y SOLICITADOS de más de 2 min); auditoría `REEMBOLSO_REINTENTADO`.
- [x] T059 [US5] Ejecutar T055 hasta que pase; añadir las pruebas de auditoría de reembolsos (`REEMBOLSO_SOLICITADO`/`COMPLETADO`/`FALLIDO` con `details` válidos) en `apps/api/test/pagos-auditoria.e2e-spec.ts`.

**Punto de control (Fase 7)**: reembolsos parcial, total, fallido y reintentado verificados.

---

## Phase 8: Historia 4 — El comerciante solo ve pedidos pagados y PENDIENTE → LISTO (Prioridad: P2) (Bloque B)

**Meta**: el comerciante no ve ni toca subpedidos de pedidos sin pagar; marca LISTO directamente.

**Prueba independiente**: con un pedido sin pagar y otro pagado, la bandeja solo trae el pagado; el pagado pasa PENDIENTE → LISTO.

- [x] T060 [P] [US4] `apps/api/test/pagos-visibilidad.e2e-spec.ts` (**primero**): la bandeja (`GET /me/sub-orders`) no incluye subpedidos de pedidos nunca pagados (`PENDIENTE_PAGO`, `RECHAZADO_PAGO`, `EXPIRADO`, `REEMBOLSADO` sin `paid_at`); sí `PAGADO`, `REEMBOLSADO_PARCIAL`, `NO_APLICA` y `REEMBOLSADO` con `paid_at` (historial, etiqueta "Reembolsado"); `GET /me/sub-orders/:id` y las acciones sobre un subpedido sin pagar → 404 idéntico al de un id inexistente; tras pagar aparece; PENDIENTE → LISTO directo (`POST /me/sub-orders/:id/ready`); ACEPTADO sigue siendo opcional; rechazar desde PENDIENTE y desde ACEPTADO con motivo; ENTREGADO por el comerciante sigue funcionando; finales inmutables (`"FR-012 ..."`, `"FR-013 ..."`, `"SC-003 ..."`, `"RB-01 ..."`).
- [x] T061 [US4] Aplicar la condición de pago en las consultas del comerciante en `apps/api/src/modules/orders/infrastructure/drizzle-pedidos.repository.ts` (`listarSubpedidosDePuestos` y la búsqueda por id: `JOIN orders` con `payment_status IN ('PAGADO','REEMBOLSADO_PARCIAL','NO_APLICA')`); actualizar `apps/api/src/modules/orders/domain/transiciones.ts` (PENDIENTE→LISTO, ACEPTADO→RECHAZADO) y los casos de uso de `ready` y `reject`; mantener la prueba de equivalencia de T033.
- [x] T062 [US4] Ejecutar T060 hasta que pase y revisar que `apps/api/test/pedidos-comerciante.e2e-spec.ts` y `rb01-pedidos.e2e-spec.ts` siguen en verde (adaptados al contrato, nunca debilitados).

**Punto de control (Fase 8)**: visibilidad y transiciones del comerciante verificadas.

---

## Phase 9: Matriz de pagos, límites y aislamiento (Bloque B)

**Meta**: cada celda de la matriz de research R5, los límites de peticiones y el 404 de pedido ajeno comprobados por HTTP.

- [x] T063 [P] [US2] `apps/api/test/pagos-matriz.e2e-spec.ts` (**primero**): por HTTP con la pasarela simulada: aprobado → `PAGADO`; rechazado → `RECHAZADO_PAGO` y reintento con la misma preferencia → `PAGADO`; pago duplicado aprobado → reembolso total del segundo; monto incorrecto → incidencia; pago aprobado en tiempo pero que llega tras el barrido → reembolso total y `REEMBOLSADO`; pago aprobado tras `POST /orders/:id/cancelar` → reembolso total y `REEMBOLSADO`; pago `pending` no cambia el estado y, si luego se aprueba antes de expirar, → `PAGADO`; el rechazo de un pago no revierte un pedido ya `PAGADO` (`"FR-007 ..."`, `"FR-009 ..."`, `"FR-022 ..."`).
- [x] T064 [P] Límites (`apps/api/test/pagos-limites.e2e-spec.ts`, **primero**): añadir `pagos_webhook` (por IP), `pagos_preferencia` y `pagos_verificar` (por usuario) a `AccionLimitada` en `apps/api/src/modules/auth/application/ports/limite-ip.ts` y a `apps/api/src/modules/auth/infrastructure/redis-limite-ip.ts`; superado el límite → 429 `DEMASIADAS_PETICIONES` con `Retry-After`; con Redis caído los límites se desactivan y el pago sigue funcionando (`"FR-017 ..."`).
- [x] T065 [P] Aislamiento (`apps/api/test/pagos-rb01.e2e-spec.ts`, **primero**): un cliente B sobre el pedido de A en `pagar`, `verificar-pago`, `pago` y `cancelar` → 404 idéntico (mismo cuerpo) al de un id inexistente; un comerciante ajeno no ve el subpedido; el token de acceso y el secreto del webhook no aparecen en ninguna respuesta, en `audit_log.details` ni en los logs capturados (`"RB-01 ..."`, `"FR-017 ..."`).
- [x] T066 Aplicar `LimitePorIp('pagos_webhook')` y `LimitePorUsuario('pagos_preferencia'|'pagos_verificar')` en los controladores de `apps/api/src/modules/payments/presentation/` y registrar las variables `PAGOS_RL_*` en el proveedor de límites; ejecutar T063–T065 hasta que pasen.

**Punto de control (Fase 9)**: matriz, límites y aislamiento en verde.

---

## Phase 10: Concurrencia (Bloque B)

**Meta**: dos caminos que aplican el mismo pago a la vez producen un único cambio; ningún pedido queda pagado dos veces.

- [x] T067 [P] [US2] `apps/api/test/pagos-concurrencia.e2e-spec.ts` (**primero**, BD real; patrón de `pedidos-concurrencia.e2e-spec.ts`): (a) webhook y `verificar-pago` simultáneos del mismo pago → una fila en `payments`, un solo cambio a `PAGADO`, una auditoría `PAGO_APROBADO`; (b) 20 webhooks idénticos en paralelo → un solo efecto; (c) dos pagos aprobados distintos a la vez para el mismo pedido → uno `APLICADO` y el otro con reembolso total, sin interbloqueo; (d) pago aprobado y expiración simultáneos → o `PAGADO` sin stock devuelto o `EXPIRADO` con reembolso, nunca ambos; (e) rechazar y cancelar el mismo subpedido a la vez → un solo reembolso; (f) dos reintentos de reembolso a la vez → una sola llamada efectiva al proveedor (`"RB-03 ..."`, `"SC-002 ..."`).
- [x] T068 [US2] Corregir en las funciones SQL (nueva versión de la migración aún sin publicar: se edita `<timestamp>_pago_mercadopago.sql`, no se crea otra) cualquier carrera que revelen las pruebas (orden de bloqueo `orders` → `sub_orders` → `products` por id, `SKIP LOCKED` en el barrido); documentar el orden de bloqueo en un comentario de la migración.
- [x] T069 Ejecutar la suite completa: `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm --filter api test:e2e` (en segundo plano) en verde; añadir un `tests/concurrencia/README.md` con el caso de pagos si aplica.

**Punto de control (Fase 10)**: concurrencia verificada y suite completa en verde.

---

## ⛔ PARADA DEL BLOQUE B

Resumir lo hecho, mostrar el diff de reglas, funciones SQL y permisos (pagos, inventario y estados) y **esperar la revisión del usuario** antes de seguir.

---

# BLOQUE C — Pantallas, e2e y producción

## Phase 11: Historia 6 — Pantallas del cliente (Prioridad: P2) (Bloque C)

**Meta**: el cliente paga desde el celular, ve el resultado y el estado del pago.

**Prueba independiente**: a 375 px, carrito → "Pagar con Mercado Pago" (redirección) → Mis pedidos con contador → detalle con estado de pago y reembolsos.

- [x] T070 [US6] Leer `apps/web/AGENTS.md` y la guía correspondiente en `node_modules/next/dist/docs/` (parámetros de ruta, `useParams`, `<Suspense>` para `useSearchParams`); anotar en el traspaso lo que aplique a las pantallas de pago.
- [x] T071 [P] [US6] `apps/web/src/lib/pagos/api.ts` (`iniciarPago`, `verificarPago`, `verPagoPedido`, `cancelarPedidoNoPagado` con los tipos de `@mercado/shared`) y componentes `apps/web/src/components/pagos/{boton-pagar,contador-expiracion,insignia-estado-pago,lista-reembolsos}.tsx` (estados vacío, cargando, error y proveedor no disponible con "Reintentar"; sin desplazamiento horizontal a 360–412 px).
- [x] T072 [US6] Ajustar `apps/web/src/app/(cliente)/carrito/page.tsx`: tras confirmar el pedido (clave de idempotencia persistente de la 005) mostrar el envío y el total, llamar a `iniciarPago` y redirigir a `urlPago`; si el proveedor falla, ir al detalle del pedido con "Pagar" disponible.
- [x] T073 [US6] `apps/web/src/app/(cliente)/pedidos/[orderId]/resultado-pago/page.tsx` ("Resultado del pago"): al llegar llama a `verificarPago` y consulta cada 3 s hasta 30 s; muestra aprobado, rechazado (con "Reintentar el pago" mientras no expire), pendiente (con aviso de que se actualizará) o vencido; la URL de retorno de las `back_urls` (`FRONT_URL_PAGO_RESULTADO`) apunta aquí.
- [x] T074 [US6] Ajustar `apps/web/src/app/(cliente)/pedidos/page.tsx` y `pedidos/[orderId]/page.tsx` (y `components/pedidos/{insignia-estado-pedido,resumen-pedido}.tsx`): etiqueta de estado de pago, botón "Pagar con Mercado Pago" y contador de expiración en `PENDIENTE_PAGO`/`RECHAZADO_PAGO`, "Cancelar pedido" en pedidos sin pagar, envío en el resumen y lista de reembolsos con su estado.

**Punto de control (Fase 11)**: pantallas del cliente usables a 360, 375 y 412 px (comprobación manual y de la 12).

---

## Phase 12: Comerciante y admin (Bloque C)

- [x] T075 [P] [US4] Ajustar `apps/web/src/app/(comerciante)/mi-puesto/pedidos/page.tsx` y `apps/web/src/components/pedidos/acciones-subpedido.tsx`: solo pedidos pagados (la API ya filtra); botón "Marcar LISTO" directo desde PENDIENTE, "En preparación" (ACEPTADO) opcional y "Rechazar" con motivo desde PENDIENTE y ACEPTADO; ENTREGADO sigue disponible.
- [x] T076 [P] [US5] `apps/web/src/app/(admin)/admin/pedidos/page.tsx`: columna "Estado de pago"; nueva `apps/web/src/app/(admin)/admin/reembolsos/page.tsx` con la lista de reembolsos FALLIDOS (y SOLICITADOS viejos) y el botón "Reintentar" con estado de carga y error; enlace en el menú del admin.

**Punto de control (Fase 12)**: flujos de comerciante y admin comprobados a mano contra la API local.

---

## Phase 13: e2e Playwright (Bloque C)

- [x] T077 [US6] `apps/web/e2e/pago-mercadopago.spec.ts` a 375 px (patrón de `compra-multivendedor.spec.ts` y `pedidos-helpers.ts`): con el proveedor simulado (la API de pruebas con `MP_MODO=sandbox` y `PasarelaMemoria`, o interceptando la navegación a `sandbox_init_point`), carrito con 2 puestos → "Pagar con Mercado Pago" → se llega a la dirección de pago; "Resultado del pago" aprobado, rechazado con reintento y pendiente (simulando el retorno); el comerciante ve el subpedido solo tras pagar y marca LISTO; el admin ve un reembolso FALLIDO y lo reintenta; sin desplazamiento horizontal a 360, 375 y 412 px (`"SC-008 ..."`).
- [x] T078 Ejecutar `pnpm --filter web exec playwright test` y `pnpm lint`, `pnpm build`, `pnpm test` en verde; ampliar `apps/web/e2e/compra-multivendedor.spec.ts` si el flujo de confirmación cambió (adaptar, no debilitar).

**Punto de control (Fase 13)**: e2e en verde.

---

## Phase 14: Producción, evidencias y cierre (Bloque C)

**Meta**: prueba manual con usuarios de Sandbox, evidencias y documentación al día. **Cada paso remoto lo autoriza el usuario en el momento.**

- [ ] T079 **Con aprobación del usuario**: `supabase db push` de las dos migraciones (`pago_mercadopago` y `pago_cron`) y comprobar `select * from cron.job` (si `pg_cron` está disponible) o la ausencia del job (si no).
- [ ] T080 **Con aprobación del usuario**: variables en Render (`MP_MODO=sandbox`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_NOTIFICATION_URL`, `FRONT_URL_PAGO_RESULTADO`, `PAGO_EXPIRACION_MIN`, `ENVIO_TARIFA_FIJA`, `PLATAFORMA_COMISION_PCT`, `PAGOS_RL_*`) y registro de la URL del webhook y la clave secreta en el panel de Mercado Pago (modo de prueba); añadir las variables a `render.yaml` con `sync: false` y al `.env.example`; documentar en `docs/despliegue.md`.
- [ ] T081 Prueba manual en producción con el **vendedor y el comprador de prueba** de Mercado Pago y tarjetas de prueba (research R11), en una ventana privada: pago aprobado (webhook y, apagándolo, verificación), pago rechazado y reintento, pago pendiente, expiración a los 30 min (stock devuelto en ≤ 35 min), rechazo de un subpedido (reembolso parcial correcto), rechazo del último (reembolso del envío) y reembolso fallido reintentado por el admin; viewport de celular.
- [ ] T082 Guardar capturas y los ids de pago de Sandbox (sin tokens ni secretos) en `docs/evidencias/008-produccion/` y escribir `docs/evidencias/008.md` (criterios SC-001 a SC-008, resultado de `pagos:verificar`, T036–T038 y pruebas manuales).
- [ ] T083 Documentación: actualizar `docs/00-ficha-maestra/ficha-maestra.md` (RB-06, RB-07 y RB-08 y la sección 7 de estados: el pago es único por pedido con Mercado Pago y `payment_status`; el flujo Yape/Plin al repartidor queda para la Spec 009 o se retira según decida el usuario), `CLAUDE.md` (variables y comandos `pagos:verificar`, módulo `payments`, excepción SQL ampliada a las funciones de pago/expiración/reembolso), la tabla de specs de `docs/00-ficha-maestra/plan-30-dias.md` (008 = pago con Mercado Pago, 009 = repartidor) y `docs/arquitectura/adr/` con un ADR corto de "reembolso con bandeja de salida" (R6); el ADR de la pasarela es T007b.
- [ ] T084 Marcar `[x]` las tareas completadas en este archivo (sin tocar el texto de las demás), ejecutar `/speckit-converge` si quedan diferencias entre spec y código y preparar el PR de cierre (CI en verde; merge solo con aprobación del usuario).

## ⛔ PARADA DEL BLOQUE C

Resumir, mostrar las evidencias y **esperar la aprobación del usuario** antes de fusionar.

---

## Dependencias y orden

- **T007a y T007b son una puerta**: sin la enmienda constitucional aprobada por el usuario no se implementa nada del resto.
- Fase 1 → 2 → 3 → 4 → 5 (Bloque A, en orden; T007c va al inicio y T035 ya está hecha). **Parada A.**
- Fases 6, 7, 8 y 9 dependen de la Fase 3; la 6 antes de la 9 (matriz con expiración); la 7 antes de la 9 (reembolsos); la 10 al final del bloque. **Parada B.**
- Fases 11 y 12 dependen del Bloque B (API estable); la 13 de la 11 y 12; la 14 de todo lo anterior. **Parada C.**
- Dentro de cada fase: pruebas primero (deben fallar), luego implementación. Las tareas `[P]` son archivos distintos.

## Paralelismo

- Fase 1: T001–T005 en paralelo; T006 tras T004.
- Fase 2: T008, T010, T012, T013 y T015 en paralelo.
- Fase 3: las pruebas T020, T023, T025, T027, T029 en paralelo entre sí (los archivos son distintos); el SQL (T022, T024, T026, T028, T030, T031) es un solo archivo y se escribe en orden.
- Fase 5: T039–T043 en paralelo.
- Bloque B: T050, T051, T055, T060, T063, T064, T065 y T067 son pruebas de archivos distintos (en paralelo).
- Bloque C: T071, T075 y T076 en paralelo.

## Estrategia de implementación

- **MVP:** Bloque A completo: el pedido se cobra una sola vez y queda `PAGADO` de forma segura e idempotente.
- Después el Bloque B (reglas, reembolsos, expiración, aislamiento), que cierra los riesgos de dinero y stock, y por último el Bloque C (pantallas, e2e y producción).
- Toda desviación del plan se detiene y se propone en spec/plan antes de seguir (CLAUDE.md).
