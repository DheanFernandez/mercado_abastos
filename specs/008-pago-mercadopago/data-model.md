# Modelo de datos: spec 008 (pago con Mercado Pago)

Migración `supabase/migrations/<timestamp>_pago_mercadopago.sql`, generada en parte con `drizzle-kit` (tablas y
columnas) y completada a mano (funciones, privilegios, `CHECK` de auditoría), como en la 005. Convenciones de la 005:
columnas en inglés, dinero en **céntimos** (`bigint`), PEN, `timestamptz`, RLS habilitado sin políticas (solo la API).
"estado_pago" de la spec = columna `orders.payment_status`.

## Tablas existentes que cambian

### `orders` (añade)

| Columna                                  | Tipo                      | Notas                                                                                                                                                                      |
| ---------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shipping_cents`                         | bigint NOT NULL DEFAULT 0 | Copia fija del envío. `CHECK >= 0`. `total_cents` = Σ subtotales + `shipping_cents`                                                                                        |
| `courier_id`                             | uuid NULL                 | FK `users(id)`; reservado para la Spec 009, sin uso aquí. **Equivalencia: `courier_id` = `repartidor_id` de la spec** (la base usa columnas en inglés)                     |
| `payment_expires_at`                     | timestamptz NULL          | `created_at + PAGO_EXPIRACION_MIN`; NULL en `NO_APLICA`                                                                                                                    |
| `paid_at`                                | timestamptz NULL          | Cuándo se aplicó el pago. Distingue "pagado y luego reembolsado" (el comerciante conserva su historial) de "nunca pagado" (no lo ve): ambos pueden acabar en `REEMBOLSADO` |
| `mp_preference_id`                       | text NULL                 | Preferencia reutilizable                                                                                                                                                   |
| `mp_init_point`, `mp_sandbox_init_point` | text NULL                 | Direcciones de pago (no son secretos)                                                                                                                                      |

- `payment_status`: `CHECK` ampliado a `NO_APLICA`, `PENDIENTE_PAGO`, `PAGADO`, `RECHAZADO_PAGO`, `EXPIRADO`,
  `REEMBOLSADO_PARCIAL`, `REEMBOLSADO` (se hace DROP + ADD del `orders_payment_status_valido`).
- Nuevos `CHECK`: `orders_shipping_no_negativo`; `orders_expiracion_coherente` (`payment_expires_at IS NOT NULL` cuando
  `payment_status <> 'NO_APLICA'`).
- Índice parcial `orders_por_expirar_idx (payment_expires_at) WHERE payment_status IN ('PENDIENTE_PAGO','RECHAZADO_PAGO')`.
- Relleno: pedidos existentes quedan con `shipping_cents = 0`, `payment_status = 'NO_APLICA'`.

### `sub_orders` (añade)

| Columna            | Tipo                            | Notas                                                                                                     |
| ------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `commission_pct`   | numeric(5,2) NOT NULL DEFAULT 0 | Copia fija de `PLATAFORMA_COMISION_PCT`; `CHECK 0..100`                                                   |
| `commission_cents` | bigint NOT NULL DEFAULT 0       | `round(subtotal × pct / 100)`; `CHECK >= 0 AND <= subtotal_cents`                                         |
| `settlement_cents` | bigint NOT NULL                 | `subtotal_cents − commission_cents` (`monto_liquidacion`); `CHECK` de igualdad. Relleno: `subtotal_cents` |

- `sub_orders_reason_solo_rechazo` (hoy: motivo ⇔ `RECHAZADO`) se **reemplaza** por `sub_orders_reason_por_estado`:
  `RECHAZADO` exige motivo; `CANCELADO` puede llevarlo; los demás estados no. La longitud 5–200 se mantiene.

## Tablas nuevas

### `payments` (un pago del proveedor)

| Columna                    | Tipo                      | Notas                                                                                                                                                                                                |
| -------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                       | uuid PK                   |                                                                                                                                                                                                      |
| `order_id`                 | uuid NOT NULL FK `orders` | `ON DELETE restrict`. Un pedido puede tener varios pagos (reintentos, duplicados)                                                                                                                    |
| `mp_payment_id`            | text NOT NULL             | **UNIQUE** (idempotencia, decisión 7)                                                                                                                                                                |
| `status`                   | text NOT NULL             | Del proveedor: `approved`, `rejected`, `pending`, `in_process`, `authorized`, `cancelled`, `refunded`, `charged_back`, `in_mediation` (CHECK lista cerrada; otro valor se guarda como `desconocido`) |
| `status_detail`            | text NULL                 | Máx. 100                                                                                                                                                                                             |
| `amount_cents`             | bigint NOT NULL           | `transaction_amount` convertido a céntimos                                                                                                                                                           |
| `currency`                 | text NOT NULL             | Normalmente `PEN`                                                                                                                                                                                    |
| `approved_at`              | timestamptz NULL          | `date_approved` del proveedor                                                                                                                                                                        |
| `outcome`                  | text NOT NULL             | `APLICADO`, `REGISTRADO`, `DUPLICADO`, `TARDIO`, `INCIDENCIA`; CHECK lista cerrada                                                                                                                   |
| `created_at`, `updated_at` | timestamptz               |                                                                                                                                                                                                      |

No se guarda ningún dato de tarjeta ni del pagador. Índice `payments_order_idx (order_id)`. Un `payments` por pedido
con `outcome = 'APLICADO'` como máximo: índice único parcial `payments_un_aplicado_uidx (order_id) WHERE outcome = 'APLICADO'`
(tercera barrera contra "pagado dos veces").

### `webhook_events` (idempotencia de notificaciones)

| Columna         | Tipo             | Notas                                                    |
| --------------- | ---------------- | -------------------------------------------------------- |
| `id`            | uuid PK          |                                                          |
| `request_id`    | text NOT NULL    | `x-request-id`; **UNIQUE**                               |
| `mp_payment_id` | text NULL        |                                                          |
| `topic`         | text NOT NULL    | `payment` u otro (los otros se guardan y se ignoran)     |
| `received_at`   | timestamptz      | default `now()`                                          |
| `processed_at`  | timestamptz NULL | NULL = pendiente de procesar (reintento de Mercado Pago) |
| `result`        | text NULL        | `APLICADO`, `NO_OP`, `INCIDENCIA`, `IGNORADO`            |

Sin cuerpo ni cabeceras guardados (nada sensible). Retención: 30 días, por el job `purgar-webhook-events` de la migración de cron (sin `pg_cron`, no se purga).

### `refunds`

| Columna                                    | Tipo                        | Notas                                                                                        |
| ------------------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------- |
| `id`                                       | uuid PK                     |                                                                                              |
| `order_id`                                 | uuid NOT NULL FK            |                                                                                              |
| `sub_order_id`                             | uuid NULL FK                | NOT NULL si `type = 'SUBPEDIDO'`                                                             |
| `payment_id`                               | uuid NOT NULL FK `payments` | Pago del que se devuelve                                                                     |
| `type`                                     | text NOT NULL               | `SUBPEDIDO`, `ENVIO`, `TOTAL` (pedido expirado/cancelado), `DUPLICADO`                       |
| `amount_cents`                             | bigint NOT NULL             | `CHECK > 0`                                                                                  |
| `status`                                   | text NOT NULL               | `SOLICITADO` → `COMPLETADO` \| `FALLIDO`; `FALLIDO` → `SOLICITADO` (reintento)               |
| `idempotency_key`                          | uuid NOT NULL               | Estable; se envía como `X-Idempotency-Key`. UNIQUE                                           |
| `mp_refund_id`                             | text NULL                   | Obligatorio con `COMPLETADO` (CHECK)                                                         |
| `error_code`                               | text NULL                   | Código sanitizado (`PROVEEDOR_NO_DISPONIBLE`, `RECHAZADO_POR_PROVEEDOR`, …); sin texto libre |
| `attempts`                                 | integer NOT NULL DEFAULT 0  |                                                                                              |
| `requested_by`                             | uuid NULL FK `users`        | Quien causó el reembolso (comerciante/cliente) o NULL = sistema                              |
| `created_at`, `updated_at`, `completed_at` | timestamptz                 |                                                                                              |

Índices únicos parciales: `refunds_subpedido_uidx (sub_order_id) WHERE type = 'SUBPEDIDO'`,
`refunds_envio_uidx (order_id) WHERE type = 'ENVIO'`, `refunds_total_uidx (order_id) WHERE type = 'TOTAL'`.
`refunds_estado_idx (status, created_at)` para la lista del admin. Invariante (comprobada en
`registrar`/`completar`): Σ `amount_cents` de reembolsos no fallidos de un `payment_id` ≤ `payments.amount_cents`.

## Máquina de estados de `orders.payment_status`

```text
NO_APLICA                                  (terminal; pedidos antiguos o MP_MODO=deshabilitado)

PENDIENTE_PAGO ──pago aprobado y cuadra──► PAGADO ──reembolso parcial completado──► REEMBOLSADO_PARCIAL
      │  ▲                                    │                                          │
      │  └──pago rechazado── RECHAZADO_PAGO   └──todos los subpedidos sin efecto,        └─► REEMBOLSADO
      │        │      (reintenta → PENDIENTE_PAGO o PAGADO)    reembolsos completos ─────────► REEMBOLSADO
      └─vence/cancela cliente─┴────────► EXPIRADO ──pago aprobado tardío, reembolso total completado──► REEMBOLSADO
```

Reglas: `RECHAZADO_PAGO` se vuelve pagable de nuevo (el cliente reintenta; un nuevo pago aprobado lo pasa a
`PAGADO`). `EXPIRADO` solo avanza a `REEMBOLSADO`. `PAGADO` y `REEMBOLSADO_PARCIAL` no vuelven atrás. Todas las
transiciones solo las hacen las funciones SQL de [research.md](research.md) R3 y se auditan; el dominio TypeScript
(`payments/domain/estado-pago.ts`) las replica y una prueba exhaustiva compara ambas.

**Estado derivado del pedido (`EstadoPedido`)** no cambia: con todos los subpedidos `CANCELADO` (expirado) se sigue
derivando `CANCELADO`.

## Estados del reembolso

```text
SOLICITADO ──proveedor OK──► COMPLETADO
    │ ▲
    ▼ └──admin "Reintentar" (o SOLICITADO > 2 min sin cerrar)
  FALLIDO
```

`COMPLETADO` es final. `fallar_reembolso` incrementa `attempts`.

## Funciones SQL (resumen de contratos)

Todas `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `EXECUTE` solo `service_role` y propietario.
Excepciones de negocio `P0001` con `DETAIL` JSON: `NO_ENCONTRADO`, `PEDIDO_NO_PAGABLE`, `PEDIDO_EXPIRADO`,
`TRANSICION_INVALIDA`, `OPERACION_NO_PERMITIDA` (`regla`: `PEDIDO_SIN_PAGAR`, `REEMBOLSO_EXCEDE_PAGO`).

| Función (firma abreviada)                                                                       | Devuelve                                                                          |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `crear_pedido(cliente, clave, items, ctx, envio_cents, expira_min, comision_pct, con_pago)`     | `{ pedido_id, reutilizado }` (como v1)                                            |
| `preparar_pago(pedido, cliente, ctx)`                                                           | `{ total_cents, shipping_cents, expira_en, preferencia?, subpedidos[] }`; 404/409 |
| `registrar_preferencia(pedido, pref_id, init, sandbox, ctx)`                                    | `{ preferencia_id, init_point, sandbox_init_point }` (la guardada)                |
| `registrar_evento_webhook(request_id, mp_payment_id, tipo)`                                     | `{ nuevo boolean, procesado boolean }`                                            |
| `marcar_evento_procesado(request_id, resultado)`                                                | void                                                                              |
| `registrar_pago(pedido, mp_payment_id, estado, detalle, monto_cents, moneda, aprobado_en, ctx)` | `{ resultado, payment_status, reembolso_id? }`                                    |
| `cancelar_pedido_no_pagado(pedido, cliente, ctx)`                                               | `{ payment_status: 'EXPIRADO' }`                                                  |
| `expirar_pedidos_no_pagados(p_limite integer DEFAULT 200)`                                      | `integer` (pedidos expirados; `crear_pedido` v2 lo llama antes de reservar)       |
| `cambiar_estado_subpedido(…)` v2 (misma firma que v1)                                           | + `reembolsos: [ids]` para que la API los ejecute                                 |
| `completar_reembolso(reembolso, mp_refund_id, ctx)`                                             | `{ payment_status }`                                                              |
| `fallar_reembolso(reembolso, error_code, ctx)`                                                  | void                                                                              |
| `reintentar_reembolso(reembolso, actor_admin, ctx)`                                             | `{ reembolso_id, estado: 'SOLICITADO' }`                                          |

## Auditoría (`audit_log_action_valida`: 48 → 62 acciones)

DROP + ADD del `CHECK` con la lista completa (las 48 existentes + 14 nuevas). Cada una con sus `details` en
`DETALLES_POR_ACCION` (TypeScript) y escritos por `auditar_desde_sql` (SQL); una prueba valida las dos formas.

`PAGO_PREFERENCIA_CREADA`, `PAGO_PENDIENTE`, `PAGO_APROBADO`, `PAGO_RECHAZADO`, `PAGO_INCIDENCIA`, `PAGO_DUPLICADO`,
`PAGO_TARDIO`, `PEDIDO_EXPIRADO`, `PEDIDO_CANCELADO_SIN_PAGO`, `REEMBOLSO_SOLICITADO`, `REEMBOLSO_COMPLETADO`,
`REEMBOLSO_FALLIDO`, `REEMBOLSO_REINTENTADO`, `WEBHOOK_FIRMA_INVALIDA`.

Los `details` nunca incluyen el token, el secreto, la firma ni datos del pagador; solo ids de pedido/pago/reembolso,
montos en céntimos, estados y códigos. Expiración y barrido usan actor `NULL` (sistema); `audit_log.actor_id` y
`stock_movements.actor_id` ya admiten `NULL`; **[por verificar en T-A]** que `auditar_desde_sql` tolera actor `NULL`
(`actor_role` queda nulo).

## Segunda migración (condicionada): `<timestamp>_pago_cron.sql`

Solo agenda `pg_cron` si la extensión está disponible (R7): el job `expirar-pedidos-no-pagados` (cada 5 min) y el job
`purgar-webhook-events` (diario, `0 3 * * *`: borra `webhook_events` con `received_at` de más de 30 días). Sin objetos de
datos. Reversible con `select cron.unschedule('expirar-pedidos-no-pagados')` y `…('purgar-webhook-events')`.

## Validaciones compartidas (`@mercado/shared`)

- `EstadoPago` (7 valores), `EstadoReembolso`, `TipoReembolso`, `EstadoPagoProveedor`.
- `PagoPedidoDto` (estado, total, envío, expira en, reembolsos), `ReembolsoDto`, `IniciarPagoRespuesta`
  (`urlPago`, `expiraEn`), `VerificarPagoRespuesta` (`estadoPago`, `pagado`).
- Códigos de error: `PEDIDO_NO_PAGABLE` (409), `PEDIDO_EXPIRADO` (409), `PAGO_PROVEEDOR_NO_DISPONIBLE` (502),
  `FIRMA_WEBHOOK_INVALIDA` (401); `ReglaPedido.PEDIDO_SIN_PAGAR`.
