# Implementation Plan: Pago único del pedido con Mercado Pago, envío, expiración y reembolsos

**Branch**: `008-pago-mercadopago` | **Date**: 2026-11-17 | **Spec**: [spec.md](spec.md) | **Estado**: Spec aprobada (2026-11-17); plan y tareas en revisión

**Input**: Feature specification from `specs/008-pago-mercadopago/spec.md`

## Summary

El cliente confirma su carrito multivendedor: el pedido se crea con el stock reservado, `payment_status =
PENDIENTE_PAGO`, un envío fijo y una hora límite de pago. Una segunda llamada crea (o reutiliza) **una sola
preferencia de Checkout Pro** y la web redirige a Mercado Pago. El pedido pasa a `PAGADO` cuando el servidor
confirma, consultando a Mercado Pago, un pago aprobado con el monto exacto: por el webhook firmado o, si este no
llega, por la verificación que dispara la pantalla "Resultado del pago". Los pedidos sin pagar expiran y devuelven
el stock; rechazar o cancelar un subpedido pagado genera un reembolso parcial (y total con envío cuando todo queda
sin efecto); los fallos de reembolso los reintenta el admin.

Enfoque técnico ([research.md](research.md)):

- **Módulo nuevo `payments`** (pasarela, webhook, verificar, reembolsos) con una interfaz propia `PasarelaPagos`: el
  SDK oficial `mercadopago` 3.6.2 solo vive en `infrastructure/`; los tests usan un doble en memoria y, para el
  adaptador real, un mock HTTP (R2, R9).
- **Toda transición de pago, expiración y reembolso son funciones SQL** `SECURITY DEFINER` con `FOR UPDATE` sobre la
  fila del pedido (mismo patrón que `crear_pedido`): `registrar_pago`, `expirar_pedido`,
  `expirar_pedidos_no_pagados`, `cancelar_pedido_no_pagado`, `preparar_pago`, `registrar_preferencia`,
  `completar_reembolso`, `fallar_reembolso`, `reintentar_reembolso`; `crear_pedido` y `cambiar_estado_subpedido` se
  reemplazan por una v2. `EXECUTE` queda revocado a `PUBLIC`, `anon` y `authenticated` (R3).
- **Reembolso con patrón "bandeja de salida"**: la transacción SQL deja el reembolso `SOLICITADO` (con su clave de
  idempotencia estable); la API llama a Mercado Pago **después** de confirmar y marca `COMPLETADO` o `FALLIDO`. El
  estado de pago del pedido solo cambia cuando el reembolso se completa (R6).
- **Webhook**: firma HMAC-SHA256 propia (manifiesto `id:…;request-id:…;ts:…;`, tiempo constante), `webhook_events`
  `UNIQUE(request_id)`, consulta del pago real al proveedor y validación de referencia, moneda y monto (R4, R5).
- **Una migración** `…_pago_mercadopago.sql` (tablas, columnas, `CHECK`, funciones, privilegios, ampliación de
  `audit_log_action_valida` de 48 a 62 acciones con DROP + ADD de la lista completa) y **una migración aparte
  condicionada** `…_pago_cron.sql` que agenda `pg_cron` solo si la extensión está disponible (R7).
- **Visibilidad del comerciante** en la propia consulta y en la función de transición (404 si el pedido no está
  pagado); **PENDIENTE → LISTO directo** y rechazo desde ACEPTADO en la función SQL y en el dominio (R8).

## Technical Context

**Language/Version**: TypeScript 6 estricto sobre Node.js 24; ESM. SQL de PostgreSQL 17 (plpgsql).

**Primary Dependencies**: una nueva en la API: `mercadopago` 3.6.2 (SDK oficial, estable al 2026-11-17). De desarrollo:
`msw` 2.x para el mock HTTP del adaptador (no hay `nock` ni `msw` en el repo; R9). Sin dependencias nuevas en la web.

- **API:** NestJS 12, Drizzle ORM + postgres.js, zod 4, `@nestjs/swagger`.
- **Web:** Next.js 16, React 19, Tailwind 4 (lee `apps/web/AGENTS.md` antes de tocar la web).
- **Compartido:** `@mercado/shared` (enums de estado de pago y reembolso, esquemas de respuesta, 14 acciones de
  auditoría nuevas, 4 códigos de error nuevos).

**Storage**: PostgreSQL 17 (Supabase): 3 tablas nuevas (`payments`, `webhook_events`, `refunds`), columnas nuevas en
`orders` y `sub_orders`, 10 funciones nuevas o reemplazadas, `CHECK` de `audit_log` ampliado ([data-model.md](data-model.md)).
Redis solo para los límites de peticiones (si cae, se desactivan como hoy); nada oficial vive en Redis.

**Testing**:

- **Vitest** unitarias: firma del webhook (válida / `ts` alterado / secreto incorrecto / `data.id` en mayúsculas),
  máquina de estados de pago y de reembolso, cálculo de total y de monto de liquidación, esquema de entorno
  (fail-fast), construcción de la preferencia.
- **Vitest + Supertest** con PostgreSQL real en Docker y `PasarelaPagos` simulada: aprobado, rechazado y reintento,
  duplicado, monto o moneda incorrectos, pago tras expiración y tras cancelación, reembolso parcial, total con envío,
  fallo y reintento de reembolso, visibilidad del comerciante, 404 de pedido ajeno, límites de peticiones.
- **msw** solo en el test del adaptador real (cabeceras, montos decimales, `X-Idempotency-Key`, tiempo máximo 10 s).
- **Concurrencia**: webhook y verificar-pago simultáneos del mismo pago → un solo cambio; dos pagos aprobados a la
  vez → uno aplicado y el otro reembolsado; rechazar y cancelar a la vez → un solo reembolso.
- **Expiración**: `expirar_pedidos_no_pagados()` se prueba por **llamada directa** (la imagen `postgres:17-alpine` no
  trae `pg_cron`, R7), adelantando `payment_expires_at` con `UPDATE`.
- **Verificación temprana**: transacción con `ROLLBACK` contra Supabase real (como T018 de la 005) y una preferencia
  real en Sandbox con las credenciales de prueba del usuario.
- **Playwright** (375 px) hasta la redirección, con el proveedor simulado.

**Target Platform**: API en Render (gratis, puede dormir), web en Vercel, base de datos en Supabase.

**Project Type**: aplicación web (monorepo pnpm: `apps/api`, `apps/web`, `packages/shared`).

**Performance Goals**: pedido `PAGADO` en menos de 1 min tras volver de Mercado Pago aunque el webhook no llegue
(polling cada 3 s hasta 30 s + verificación inmediata); stock de pedidos no pagados devuelto en ≤ 35 min (límite 30
min + barrido cada 5 min + verificación perezosa).

**Constraints**: llamadas a Mercado Pago con tiempo máximo de 10 s (`PAGO_PROVEEDOR_NO_DISPONIBLE`, 502); el fallo del
proveedor no bloquea crear pedidos ni el resto del flujo (principio X); sin estado en memoria; el token de acceso
solo en el servidor y nunca en logs; no se guardan datos de tarjeta.

**Scale/Scope**: piloto (~200 puestos). 6 operaciones REST nuevas y 2 modificadas ([contracts/openapi.yaml](contracts/openapi.yaml));
4 pantallas nuevas o modificadas del cliente, 1 del comerciante, 1 del admin.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] **I y «Restricciones tecnológicas»: enmienda MINOR 1.1.0 aprobada y ADR-009 escrito (T007a, T007b, 2026-11-29).** Spec aprobada el 2026-11-17; rama `008-pago-mercadopago`; plan y tareas esperan aprobación antes de
      escribir código. Nota: `docs/00-ficha-maestra/plan-30-dias.md` numera "008 selección de reparto" y "009 pago directo";
      esa numeración queda superada por la decisión del usuario (008 = pago con Mercado Pago, 009 = repartidor). Se
      actualiza el plan de 30 días en el cierre (tarea de documentación).
- [x] **II. Monolito modular:** módulo nuevo `payments` con `domain/` sin NestJS, BD ni Redis (prueba de
      arquitectura). `payments` no lee tablas de `orders` desde TypeScript: usa funciones SQL. `orders` solo ve sus
      propias columnas. **Excepción acotada ampliada** (ver Complexity Tracking): las funciones de pago tocan
      `orders`, `sub_orders`, `order_items`, `products`, `stock_movements`, `audit_log`.
- [x] **III. Backend como única puerta:** el navegador solo recibe la dirección de pago; precios, envío, totales,
      estados y reembolsos los decide la API; el webhook nunca confía en el cuerpo.
- [x] **IV. PostgreSQL fuente de verdad:** todas las transiciones con `FOR UPDATE` y restricciones (`UNIQUE` de
      `mp_payment_id`, `request_id`, un reembolso por subpedido; `CHECK` de montos y estados); migración en
      `supabase/migrations` por Supabase CLI.
- [x] **V. Redis solo acelera:** solo límites de peticiones; correcto sin Redis.
- [x] **VI. Backend sin estado:** sin estado en memoria; el webhook se procesa en la petición y es idempotente. La
      expiración corre en la BD (`pg_cron`), no en el proceso; el respaldo es la verificación perezosa.
- [x] **VII. Contratos de API (aclarado por la enmienda 1.1.0):** `/api/v1`, [contracts/openapi.yaml](contracts/openapi.yaml), esquemas zod en
      `packages/shared`, errores uniformes con 4 códigos nuevos, idempotencia del pago por `UNIQUE(mp_payment_id)` y del
      reembolso por clave estable. El webhook vive en `/api/v1/payments/webhook` (se registra esa URL en Mercado Pago).
- [x] **VIII. Estados explícitos y auditados:** máquina del estado de pago en `payments/domain` y en las funciones SQL
      (prueba de equivalencia, como en la 005); 14 acciones de auditoría nuevas (62 en total).
- [x] **IX. Seguridad por defecto:** webhook público con firma y límite por IP; preferencia y verificación con límite por
      usuario y rol `CLIENTE`; pedido ajeno → 404; reintento de reembolso solo `ADMIN`; secretos solo en entorno.
- [x] **X. Dependencias externas desacopladas:** `PasarelaPagos` como puerto; `MP_MODO=deshabilitado` mantiene el flujo
      antiguo (`NO_APLICA`); si Mercado Pago cae, crear pedidos y reembolsos pendientes no se bloquean.
- [x] **XI. Pruebas:** ver Testing; reglas con id (`"RB-03 …"`; los ids de pago nuevos se definen en las tareas).
- [x] **XII. Móvil primero:** pantallas a 375 px, comprobadas a 360 y 412 px.

### Complexity Tracking

| Desviación                                                                                                                                    | Por qué                                                                                                                                                                                                       | Alternativa descartada                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Funciones SQL de pago/expiración tocan tablas de `orders`, inventario y auditoría (principio II)                                              | Estado de pago, subpedidos y stock deben cambiar en una sola transacción bloqueada (expirar = cancelar + devolver stock); misma excepción ya aprobada para `crear_pedido`                                     | Orquestar desde TypeScript: ventanas entre pasos y orden de bloqueo disperso                       |
| El estado de pago del pedido cambia a `REEMBOLSADO*` al **completarse** el reembolso, no al solicitarlo                                       | Evita decir "reembolsado" cuando Mercado Pago aún no devolvió el dinero; los FALLIDOS quedan visibles al admin                                                                                                | Cambiar al solicitar: estado optimista falso si el proveedor falla                                 |
| El webhook se procesa dentro de la petición (consulta a Mercado Pago ≤ 10 s) y responde 200 solo tras confirmar                               | Render gratis puede dormir: un trabajo en segundo plano sin respuesta se perdería; si falla, 503 y Mercado Pago reintenta                                                                                     | Responder 200 y procesar en cola: pérdida silenciosa si el proceso muere; la cola exige Redis      |
| `crear_pedido` cambia de firma (más parámetros: tarifa, expiración, modo de pago)                                                             | El envío, el estado inicial y la hora límite deben fijarse en la misma transacción que el stock; la API pasa la configuración                                                                                 | Segunda función que "convierte" el pedido: ventana con pedido sin total                            |
| **Pasarela de pagos (Mercado Pago) frente a la tabla de la constitución "Pagos V1: Yape/Plin directos al repartidor; sin pasarela bancaria"** | Decisión del usuario para esta spec (pago único del pedido, Sandbox). Sustituir un elemento de esa tabla exige ADR y enmienda MINOR (gobernanza): tareas T007a/T007b, **puerta previa a todo código**         | Mantener Yape/Plin: contradice el pago único multivendedor y los reembolsos automáticos de la spec |
| **Principio VII: "validar pago idempotente mediante `Idempotency-Key`"**                                                                      | El webhook de Mercado Pago no envía esa cabecera: la idempotencia del pago es `UNIQUE(mp_payment_id)` + `UNIQUE(request_id)`; la de reembolsos, su clave estable. Se propone aclararlo en la enmienda (T007a) | Exigir la cabecera al proveedor: imposible                                                         |
| Validación de firma propia en vez del validador del SDK                                                                                       | El manifiesto es corto y estable; se prueba al 100 % sin red y no hay dependencia de una API del SDK no verificada                                                                                            | `mercadopago` expone validador: no confirmado en la documentación consultada (R4)                  |

## Project Structure

### Documentation (this feature)

```text
specs/008-pago-mercadopago/
├── spec.md
├── plan.md              # este archivo
├── research.md          # fase 0
├── data-model.md        # fase 1
├── quickstart.md        # fase 1
├── contracts/openapi.yaml
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks (misma pasada)
```

### Source Code (repository root)

```text
packages/shared/src/
├── orders/enums.ts                  # EstadoPago ampliado (7), ReglaPedido + PEDIDO_SIN_PAGAR
├── payments/{enums,schemas,types}.ts  # EstadoReembolso, TipoReembolso, EstadoPagoProveedor, DTO de pago/reembolso
├── audit/acciones.ts                # + 14 acciones (48 → 62)
└── errors.ts                        # + PEDIDO_NO_PAGABLE 409, PEDIDO_EXPIRADO 409, PAGO_PROVEEDOR_NO_DISPONIBLE 502, FIRMA_WEBHOOK_INVALIDA 401

apps/api/src/
├── config/env.schema.ts             # + MP_*, PAGO_*, ENVIO_TARIFA_FIJA, PLATAFORMA_COMISION_PCT, PAGOS_RL_*
├── modules/payments/
│   ├── domain/            # estado-pago.ts, firma-webhook.ts, monto.ts, estado-reembolso.ts (+ *.spec.ts)
│   ├── application/       # ports/{pasarela-pagos,pagos.repository}.ts, preparar-pago, procesar-webhook,
│   │                      #   verificar-pago, cancelar-pedido-no-pagado, ejecutar-reembolsos, reintentar-reembolso
│   ├── infrastructure/    # mercadopago-pasarela.ts, pasarela-deshabilitada.ts, pasarela-memoria.ts (tests),
│   │                      #   drizzle-pagos.repository.ts, errores-funciones.ts
│   ├── presentation/      # payments-webhook.controller.ts, order-payments.controller.ts, admin-refunds.controller.ts, dto.ts
│   └── payments.module.ts
├── modules/orders/        # visibilidad del comerciante, MARCAR_LISTO desde PENDIENTE, columnas de pago en el DTO
├── modules/audit/domain/detalles-por-accion.ts   # + detalles de las 14 acciones
├── modules/auth/application/ports/limite-ip.ts   # + 'pagos_webhook' | 'pagos_preferencia' | 'pagos_verificar'
└── scripts/verificar-pagos.ts       # verificación temprana (ROLLBACK) + preferencia real Sandbox

apps/api/test/  pagos-esquema, pagos-webhook, pagos-verificar, pagos-expiracion, pagos-reembolsos, pagos-visibilidad,
                pagos-rb01, pagos-limites, pagos-concurrencia (*.e2e-spec.ts); test/setup/pagos.ts (doble de la pasarela)
supabase/migrations/<timestamp>_pago_mercadopago.sql
supabase/migrations/<timestamp>_pago_cron.sql        # condicionada a pg_cron

apps/web/src/
├── app/(cliente)/pedidos/[orderId]/resultado-pago/page.tsx   # Resultado del pago (polling 3 s / 30 s)
├── app/(cliente)/{carrito,pedidos}/…                         # botón Pagar, contador, estado de pago, reembolsos
├── app/(comerciante)/mi-puesto/pedidos/…                     # "Marcar LISTO" directo
├── app/(admin)/admin/{pedidos,reembolsos}/…                  # columna de pago; FALLIDOS con Reintentar
├── components/pagos/{boton-pagar,contador-expiracion,insignia-estado-pago,lista-reembolsos}.tsx
└── lib/pagos/api.ts

apps/web/e2e/  pago-mercadopago.spec.ts (375 px, hasta la redirección; proveedor simulado)
docs/evidencias/008.md y docs/evidencias/008-produccion/
```

**Structure Decision**: monorepo existente; `payments` con la misma disposición que `orders` y `market`.

## Notas

- **Revisión por bloques:** A (datos/API), B (reglas, concurrencia, aislamiento) y C (pantallas, e2e, producción). El
  agente se detiene al final de cada bloque. Los bloques A y B tocan pagos, inventario, estados y permisos: su diff se
  revisa explícitamente (CLAUDE.md).
- **Solo Sandbox:** nada se aplica en remoto sin orden del usuario; el `supabase db push` y el registro de la URL del
  webhook en el panel de Mercado Pago son pasos manuales del usuario.
- **Sin `pg_cron` (R7):** el límite de "≤ 35 min" (SC-004) solo se cumple con el barrido programado. Respaldo: `crear_pedido` v2 ejecuta antes un barrido acotado (hasta 200 pedidos vencidos) y existe el barrido perezoso por pedido; la garantía pasa a depender de la actividad. **Aceptado por el usuario (2026-11-29).** El usuario habilita `pg_cron` en el dashboard de Supabase; la migración de cron solo agenda si existe.
- **Verificación temprana (T-A):** sin acceso a la base de Supabase (decisión del usuario): `pagos:verificar` es local; `pg_cron` lo habilita el usuario. Pendiente: transporte HTTP del SDK (T007c) y la firma con una notificación real (`data.id` se normaliza siempre a minúsculas).
- **`MP_MODO` en producción:** `deshabilitado` hace fallar el arranque (decisión del usuario, 2026-11-29).
