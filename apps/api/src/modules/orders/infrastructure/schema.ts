import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from '../../auth/infrastructure/schema.js';
import { products } from '../../catalog/infrastructure/schema.js';
import { stalls } from '../../market/infrastructure/schema.js';

// Tablas del módulo orders (specs 005+006, data-model.md). Solo los repositorios de orders/infrastructure
// las usan. Las FK hacia `users`, `stalls` y `products` son solo una red de seguridad del esquema (plan,
// Complexity Tracking): orders nunca lee ni escribe tablas de otros módulos desde TypeScript; las
// funciones SQL `crear_pedido` y `cambiar_estado_subpedido` son la única frontera cruzada. RLS sin políticas.

const ahora = (nombre: string) => timestamp(nombre, { withTimezone: true }).notNull().defaultNow();

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Spec 011: código legible AYM-XXXXXX (alfabeto sin 0/O/1/I/L/U), único; lo asigna `crear_pedido`.
    code: text('code')
      .notNull()
      .default(sql`"public"."generar_codigo_pedido"()`),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    // Copia del nombre al crear: el comerciante ve para quién prepara el pedido, sin leer `users`.
    customerName: text('customer_name').notNull(),
    // Dirección y referencia de entrega (spec 009); NULL en los pedidos anteriores ("Sin dirección").
    deliveryAddress: text('delivery_address'),
    // Σ subtotales + `shippingCents` (spec 008).
    totalCents: bigint('total_cents', { mode: 'number' }).notNull(),
    // Envío fijo, copia fija al crear el pedido (spec 008).
    shippingCents: bigint('shipping_cents', { mode: 'number' }).notNull().default(0),
    // Spec 009: repartidor asignado (courier_id = repartidor_id de la spec). Nombre y teléfono del cliente se
    // copian al tomar el pedido: el módulo no lee `users` desde TypeScript.
    courierId: uuid('courier_id').references(() => users.id, { onDelete: 'restrict' }),
    courierName: text('courier_name'),
    customerPhone: text('customer_phone'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    // PIN de entrega de 4 dígitos: se genera al pagar (trigger) y solo lo ve el cliente dueño.
    deliveryPin: char('delivery_pin', { length: 4 }),
    pinAttempts: integer('pin_attempts').notNull().default(0),
    pinLockedAt: timestamp('pin_locked_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    paymentStatus: text('payment_status').notNull().default('NO_APLICA'),
    // Hora límite de pago; NULL si el pago no aplica.
    paymentExpiresAt: timestamp('payment_expires_at', { withTimezone: true }),
    // Momento en que el pedido se pagó (pago aplicado). Distingue "pagado y luego reembolsado" (el comerciante
    // conserva su historial) de "nunca pagado" (no lo ve): ambos pueden acabar en REEMBOLSADO (spec 008, FR-012).
    paidAt: timestamp('paid_at', { withTimezone: true }),
    mpPreferenceId: text('mp_preference_id'),
    mpInitPoint: text('mp_init_point'),
    mpSandboxInitPoint: text('mp_sandbox_init_point'),
    deliveryMethod: text('delivery_method').notNull().default('RECOJO'),
    idempotencyKey: uuid('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
  },
  (t) => [
    check('orders_total_positivo', sql`${t.totalCents} > 0`),
    check(
      'orders_payment_status_valido',
      sql`${t.paymentStatus} in ('NO_APLICA', 'PENDIENTE_PAGO', 'PAGADO', 'RECHAZADO_PAGO', 'EXPIRADO', 'REEMBOLSADO_PARCIAL', 'REEMBOLSADO')`,
    ),
    check('orders_shipping_no_negativo', sql`${t.shippingCents} >= 0`),
    check(
      'orders_expiracion_coherente',
      sql`${t.paymentStatus} = 'NO_APLICA' or ${t.paymentExpiresAt} is not null`,
    ),
    check('orders_delivery_method_valido', sql`${t.deliveryMethod} in ('RECOJO')`),
    check('orders_pin_formato', sql`${t.deliveryPin} is null or ${t.deliveryPin} ~ '^[0-9]{4}$'`),
    check(
      'orders_direccion_longitud',
      sql`${t.deliveryAddress} is null or char_length(${t.deliveryAddress}) between 5 and 200`,
    ),
    check('orders_pin_intentos', sql`${t.pinAttempts} between 0 and 5`),
    check('orders_code_formato', sql`${t.code} ~ '^AYM-[2-9A-HJKMNP-TV-Z]{6}$'`),
    uniqueIndex('orders_code_uidx').on(t.code),
    uniqueIndex('orders_idempotencia_uidx').on(t.customerId, t.idempotencyKey),
    index('orders_cliente_idx').on(t.customerId, t.createdAt.desc(), t.id.desc()),
    index('orders_fecha_idx').on(t.createdAt.desc(), t.id.desc()),
    // Barrido de pedidos no pagados (spec 008).
    // Spec 009: pedidos pagados que esperan repartidor y pedidos de cada repartidor.
    index('orders_disponibles_idx')
      .on(t.paidAt)
      .where(
        sql`${t.courierId} is null and ${t.paymentStatus} in ('PAGADO', 'REEMBOLSADO_PARCIAL')`,
      ),
    index('orders_repartidor_idx').on(t.courierId, t.assignedAt.desc()),
    index('orders_por_expirar_idx')
      .on(t.paymentExpiresAt)
      .where(sql`${t.paymentStatus} in ('PENDIENTE_PAGO', 'RECHAZADO_PAGO')`),
  ],
).enableRLS();

export const subOrders = pgTable(
  'sub_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    stallId: uuid('stall_id')
      .notNull()
      .references(() => stalls.id, { onDelete: 'restrict' }),
    stallCode: text('stall_code').notNull(),
    stallName: text('stall_name').notNull(),
    // Spec 011: copia fija del sector al crear el pedido (como `stallName`).
    stallSectorName: text('stall_sector_name'),
    status: text('status').notNull().default('PENDIENTE'),
    subtotalCents: bigint('subtotal_cents', { mode: 'number' }).notNull(),
    // Comisión de plataforma: copia fija al crear el pedido (spec 008). settlement = monto_liquidacion.
    commissionPct: numeric('commission_pct', { precision: 5, scale: 2 }).notNull().default('0'),
    commissionCents: bigint('commission_cents', { mode: 'number' }).notNull().default(0),
    // monto_liquidacion: columna generada = subtotal − comisión (no puede quedar incoherente).
    settlementCents: bigint('settlement_cents', { mode: 'number' })
      .notNull()
      .generatedAlwaysAs(sql`subtotal_cents - commission_cents`),
    reason: text('reason'),
    // Spec 011 (B6): hora de cada transición; NULL si no ocurrió (o no hay dato en pedidos antiguos).
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    pickedUpAt: timestamp('picked_up_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
  },
  (t) => [
    check(
      'sub_orders_status_valido',
      sql`${t.status} in ('PENDIENTE', 'ACEPTADO', 'LISTO', 'RECOGIDO', 'ENTREGADO', 'CANCELADO', 'RECHAZADO')`,
    ),
    check('sub_orders_subtotal_positivo', sql`${t.subtotalCents} > 0`),
    check(
      'sub_orders_reason_longitud',
      sql`${t.reason} is null or char_length(${t.reason}) between 5 and 200`,
    ),
    // RECHAZADO exige motivo; CANCELADO puede llevarlo (p. ej. "Pago no realizado", spec 008); los demás no.
    check(
      'sub_orders_reason_por_estado',
      sql`(${t.status} <> 'RECHAZADO' or ${t.reason} is not null) and (${t.status} in ('RECHAZADO', 'CANCELADO') or ${t.reason} is null)`,
    ),
    check('sub_orders_commission_pct_valido', sql`${t.commissionPct} between 0 and 100`),
    check(
      'sub_orders_commission_valida',
      sql`${t.commissionCents} >= 0 and ${t.commissionCents} <= ${t.subtotalCents}`,
    ),
    check(
      'sub_orders_tiempos_coherentes',
      sql`(${t.readyAt} is null or ${t.acceptedAt} is null or ${t.acceptedAt} <= ${t.readyAt}) and (${t.pickedUpAt} is null or ${t.readyAt} is null or ${t.readyAt} <= ${t.pickedUpAt}) and (${t.deliveredAt} is null or ${t.pickedUpAt} is null or ${t.pickedUpAt} <= ${t.deliveredAt})`,
    ),
    uniqueIndex('sub_orders_order_stall_uidx').on(t.orderId, t.stallId),
    index('sub_orders_puesto_idx').on(t.stallId, t.status, t.createdAt.desc(), t.id.desc()),
    index('sub_orders_order_idx').on(t.orderId),
  ],
).enableRLS();

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subOrderId: uuid('sub_order_id')
      .notNull()
      .references(() => subOrders.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    productName: text('product_name').notNull(),
    saleMode: text('sale_mode').notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
    quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
  },
  (t) => [
    check('order_items_sale_mode_valido', sql`${t.saleMode} in ('POR_UNIDAD', 'POR_KILO')`),
    check('order_items_precio_positivo', sql`${t.unitPriceCents} > 0`),
    check('order_items_subtotal_positivo', sql`${t.subtotalCents} > 0`),
    check('order_items_quantity_positiva', sql`${t.quantity} > 0`),
    // FR-008: por unidad enteros; por kilo mínimo 0,25 y de 0,25 en 0,25.
    check(
      'order_items_quantity_por_modo',
      sql`(${t.saleMode} = 'POR_UNIDAD' and ${t.quantity} = trunc(${t.quantity})) or (${t.saleMode} = 'POR_KILO' and ${t.quantity} >= 0.25 and (${t.quantity} * 4) = trunc(${t.quantity} * 4))`,
    ),
    uniqueIndex('order_items_sub_order_product_uidx').on(t.subOrderId, t.productId),
    index('order_items_product_idx').on(t.productId),
  ],
).enableRLS();

/**
 * Liquidaciones (spec 009): lo que el repartidor pagó a cada puesto al recoger un subpedido. El pago real
 * (Yape/Plin/efectivo) ocurre fuera del sistema; esta fila es su registro. UNIQUE por subpedido: recoger dos
 * veces nunca la duplica. Copia fija del código y nombre del puesto.
 */
export const settlements = pgTable(
  'settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subOrderId: uuid('sub_order_id')
      .notNull()
      .references(() => subOrders.id, { onDelete: 'restrict' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    stallId: uuid('stall_id')
      .notNull()
      .references(() => stalls.id, { onDelete: 'restrict' }),
    stallCode: text('stall_code').notNull(),
    stallName: text('stall_name').notNull(),
    courierId: uuid('courier_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    createdAt: ahora('created_at'),
  },
  (t) => [
    check('settlements_amount_no_negativo', sql`${t.amountCents} >= 0`),
    uniqueIndex('settlements_sub_order_uidx').on(t.subOrderId),
    index('settlements_fecha_idx').on(t.createdAt),
    index('settlements_order_idx').on(t.orderId),
  ],
).enableRLS();
