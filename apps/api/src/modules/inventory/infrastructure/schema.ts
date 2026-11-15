import { sql } from 'drizzle-orm';
import { bigint, check, index, numeric, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from '../../auth/infrastructure/schema.js';
import { products } from '../../catalog/infrastructure/schema.js';
import { subOrders } from '../../orders/infrastructure/schema.js';

// Tabla del módulo inventory (specs 005+006, data-model.md): registro solo de inserción de cada
// descuento o devolución de stock. Las FK son una red de seguridad del esquema; solo las funciones SQL
// `inventario_descontar` e `inventario_devolver` la escriben. RLS sin políticas.

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    // 'AJUSTE' queda reservado para cuando el ajuste manual de la 003 también registre movimientos.
    type: text('type').notNull(),
    quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull(),
    stockBefore: numeric('stock_before', { precision: 10, scale: 3 }).notNull(),
    stockAfter: numeric('stock_after', { precision: 10, scale: 3 }).notNull(),
    reason: text('reason').notNull(),
    subOrderId: uuid('sub_order_id').references(() => subOrders.id, { onDelete: 'restrict' }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('stock_movements_type_valido', sql`${t.type} in ('DESCUENTO', 'DEVOLUCION')`),
    check('stock_movements_quantity_positiva', sql`${t.quantity} > 0`),
    check('stock_movements_after_no_negativo', sql`${t.stockAfter} >= 0`),
    check(
      'stock_movements_coherente',
      sql`(${t.type} = 'DESCUENTO' and ${t.stockAfter} = ${t.stockBefore} - ${t.quantity}) or (${t.type} = 'DEVOLUCION' and ${t.stockAfter} = ${t.stockBefore} + ${t.quantity})`,
    ),
    check('stock_movements_reason_longitud', sql`char_length(${t.reason}) between 3 and 300`),
    index('stock_movements_product_idx').on(t.productId, t.createdAt.desc()),
    index('stock_movements_sub_order_idx').on(t.subOrderId),
  ],
).enableRLS();
