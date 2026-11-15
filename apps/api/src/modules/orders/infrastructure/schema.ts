import { sql } from 'drizzle-orm';
import {
  bigint,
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
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    // Copia del nombre al crear: el comerciante ve para quién prepara el pedido, sin leer `users`.
    customerName: text('customer_name').notNull(),
    totalCents: bigint('total_cents', { mode: 'number' }).notNull(),
    paymentStatus: text('payment_status').notNull().default('NO_APLICA'),
    deliveryMethod: text('delivery_method').notNull().default('RECOJO'),
    idempotencyKey: uuid('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
  },
  (t) => [
    check('orders_total_positivo', sql`${t.totalCents} > 0`),
    check('orders_payment_status_valido', sql`${t.paymentStatus} in ('NO_APLICA')`),
    check('orders_delivery_method_valido', sql`${t.deliveryMethod} in ('RECOJO')`),
    uniqueIndex('orders_idempotencia_uidx').on(t.customerId, t.idempotencyKey),
    index('orders_cliente_idx').on(t.customerId, t.createdAt.desc(), t.id.desc()),
    index('orders_fecha_idx').on(t.createdAt.desc(), t.id.desc()),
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
    status: text('status').notNull().default('PENDIENTE'),
    subtotalCents: bigint('subtotal_cents', { mode: 'number' }).notNull(),
    reason: text('reason'),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
  },
  (t) => [
    check(
      'sub_orders_status_valido',
      sql`${t.status} in ('PENDIENTE', 'ACEPTADO', 'LISTO', 'ENTREGADO', 'CANCELADO', 'RECHAZADO')`,
    ),
    check('sub_orders_subtotal_positivo', sql`${t.subtotalCents} > 0`),
    check(
      'sub_orders_reason_longitud',
      sql`${t.reason} is null or char_length(${t.reason}) between 5 and 200`,
    ),
    // El motivo solo existe en un rechazo y es obligatorio en él.
    check(
      'sub_orders_reason_solo_rechazo',
      sql`(${t.status} = 'RECHAZADO') = (${t.reason} is not null)`,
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
