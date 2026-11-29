import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from '../../auth/infrastructure/schema.js';
import { orders, subOrders } from '../../orders/infrastructure/schema.js';

// Tablas del módulo payments (spec 008, data-model.md). Las FK hacia `orders`, `sub_orders` y `users` son una
// red de seguridad del esquema; payments no lee ni escribe tablas de otros módulos desde TypeScript: usa las
// funciones SQL de pago (`registrar_pago`, `completar_reembolso`…). RLS sin políticas. No se guarda ningún dato de tarjeta.

const ahora = (nombre: string) => timestamp(nombre, { withTimezone: true }).notNull().defaultNow();

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    // Identificador del pago en Mercado Pago: UNIQUE (idempotencia, decisión 7).
    mpPaymentId: text('mp_payment_id').notNull(),
    status: text('status').notNull(),
    statusDetail: text('status_detail'),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    currency: text('currency').notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    outcome: text('outcome').notNull(),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
  },
  (t) => [
    check(
      'payments_status_valido',
      sql`${t.status} in ('approved', 'rejected', 'pending', 'in_process', 'authorized', 'cancelled', 'refunded', 'charged_back', 'in_mediation', 'desconocido')`,
    ),
    check(
      'payments_outcome_valido',
      sql`${t.outcome} in ('APLICADO', 'REGISTRADO', 'DUPLICADO', 'TARDIO', 'INCIDENCIA')`,
    ),
    check('payments_amount_no_negativo', sql`${t.amountCents} >= 0`),
    check('payments_status_detail_longitud', sql`char_length(${t.statusDetail}) <= 100`),
    uniqueIndex('payments_mp_payment_uidx').on(t.mpPaymentId),
    index('payments_order_idx').on(t.orderId),
    // Tercera barrera contra "pagado dos veces": un solo pago aplicado por pedido.
    uniqueIndex('payments_un_aplicado_uidx')
      .on(t.orderId)
      .where(sql`${t.outcome} = 'APLICADO'`),
  ],
).enableRLS();

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // `x-request-id` de la notificación: UNIQUE (idempotencia).
    requestId: text('request_id').notNull(),
    mpPaymentId: text('mp_payment_id'),
    topic: text('topic').notNull(),
    receivedAt: ahora('received_at'),
    // NULL = pendiente de procesar (Mercado Pago reintentará).
    processedAt: timestamp('processed_at', { withTimezone: true }),
    result: text('result'),
  },
  (t) => [
    check(
      'webhook_events_result_valido',
      sql`${t.result} is null or ${t.result} in ('APLICADO', 'NO_OP', 'INCIDENCIA', 'IGNORADO')`,
    ),
    uniqueIndex('webhook_events_request_uidx').on(t.requestId),
    index('webhook_events_received_idx').on(t.receivedAt),
  ],
).enableRLS();

export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    subOrderId: uuid('sub_order_id').references(() => subOrders.id, { onDelete: 'restrict' }),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    type: text('type').notNull(),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    status: text('status').notNull().default('SOLICITADO'),
    // Se envía como X-Idempotency-Key: reintentar la misma fila nunca devuelve el dinero dos veces.
    idempotencyKey: uuid('idempotency_key').notNull().defaultRandom(),
    mpRefundId: text('mp_refund_id'),
    errorCode: text('error_code'),
    attempts: integer('attempts').notNull().default(0),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    check('refunds_type_valido', sql`${t.type} in ('SUBPEDIDO', 'ENVIO', 'TOTAL', 'DUPLICADO')`),
    check('refunds_status_valido', sql`${t.status} in ('SOLICITADO', 'COMPLETADO', 'FALLIDO')`),
    check('refunds_amount_positivo', sql`${t.amountCents} > 0`),
    check(
      'refunds_subpedido_coherente',
      sql`(${t.type} = 'SUBPEDIDO') = (${t.subOrderId} is not null)`,
    ),
    check(
      'refunds_completado_con_id',
      sql`${t.status} <> 'COMPLETADO' or (${t.mpRefundId} is not null and ${t.completedAt} is not null)`,
    ),
    uniqueIndex('refunds_idempotency_uidx').on(t.idempotencyKey),
    uniqueIndex('refunds_subpedido_uidx')
      .on(t.subOrderId)
      .where(sql`${t.type} = 'SUBPEDIDO'`),
    uniqueIndex('refunds_envio_uidx')
      .on(t.orderId)
      .where(sql`${t.type} = 'ENVIO'`),
    uniqueIndex('refunds_total_uidx')
      .on(t.orderId)
      .where(sql`${t.type} = 'TOTAL'`),
    index('refunds_estado_idx').on(t.status, t.createdAt),
    index('refunds_order_idx').on(t.orderId),
  ],
).enableRLS();
