import { ESTADOS_PRODUCTO, MODOS_VENTA, PRECIO_MAXIMO_CENTIMOS } from '@mercado/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from '../../auth/infrastructure/schema.js';
import { stalls } from '../../market/infrastructure/schema.js';

// Tablas del módulo catalog (spec 003, data-model.md). Solo los repositorios de catalog/infrastructure
// las usan. Las FK hacia `stalls` y `users` son solo una red de seguridad del esquema (plan,
// Complexity Tracking): catalog nunca lee ni escribe tablas de market ni de auth. RLS sin políticas.

const ahora = (nombre: string) => timestamp(nombre, { withTimezone: true }).notNull().defaultNow();
const lista = (valores: readonly string[]) =>
  sql.raw(valores.map((valor) => `'${valor}'`).join(', '));
const UUID_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // Spec 011: identificador legible único (URL del catálogo), imagen opcional y orden de aparición.
    slug: text('slug').notNull(),
    imageUrl: text('image_url'),
    sortOrder: integer('sort_order').notNull().default(100),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
  },
  (t) => [
    check('categories_name_longitud', sql`char_length(${t.name}) between 2 and 50`),
    check('categories_name_recortado', sql`${t.name} = btrim(${t.name})`),
    // FR-001: nombre único sin distinguir mayúsculas (los espacios extremos ya vienen recortados).
    uniqueIndex('categories_name_uidx').on(sql`lower(${t.name})`),
    check(
      'categories_slug_formato',
      sql`char_length(${t.slug}) between 2 and 60 and ${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`,
    ),
    uniqueIndex('categories_slug_uidx').on(t.slug),
    check(
      'categories_image_url_longitud',
      sql`${t.imageUrl} is null or char_length(${t.imageUrl}) <= 300`,
    ),
    check('categories_sort_order_rango', sql`${t.sortOrder} between 0 and 9999`),
    index('categories_orden_idx').on(t.sortOrder, t.name),
  ],
).enableRLS();

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    stallId: uuid('stall_id')
      .notNull()
      .references(() => stalls.id, { onDelete: 'restrict' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    saleMode: text('sale_mode').notNull(),
    presentation: text('presentation').notNull(),
    priceCents: integer('price_cents').notNull(),
    status: text('status').notNull().default('ACTIVO'),
    stock: numeric('stock', { precision: 10, scale: 3 }).notNull().default('0'),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'restrict' }),
    // Specs 005+006 (research R9): nombre sin mayúsculas ni tildes para buscar; la calcula PostgreSQL.
    searchName: text('search_name').generatedAlwaysAs(sql`normalizar_busqueda(name)`),
  },
  (t) => [
    check('products_name_longitud', sql`char_length(${t.name}) between 2 and 80`),
    check('products_name_recortado', sql`${t.name} = btrim(${t.name})`),
    check(
      'products_description_longitud',
      sql`${t.description} is null or char_length(${t.description}) <= 500`,
    ),
    check('products_sale_mode_valido', sql`${t.saleMode} in (${lista(MODOS_VENTA)})`),
    check('products_presentation_longitud', sql`char_length(${t.presentation}) between 1 and 30`),
    check('products_presentation_recortada', sql`${t.presentation} = btrim(${t.presentation})`),
    check(
      'products_price_rango',
      sql`${t.priceCents} > 0 and ${t.priceCents} <= ${sql.raw(String(PRECIO_MAXIMO_CENTIMOS))}`,
    ),
    check('products_status_valido', sql`${t.status} in (${lista(ESTADOS_PRODUCTO)})`),
    check('products_stock_no_negativo', sql`${t.stock} >= 0`),
    // FR-011: por unidad la cantidad es entera.
    check(
      'products_stock_entero_por_unidad',
      sql`${t.saleMode} <> 'POR_UNIDAD' or ${t.stock} = trunc(${t.stock})`,
    ),
    // FR-007: mismo nombre y presentación una sola vez por puesto, sin distinguir mayúsculas.
    uniqueIndex('products_stall_nombre_uidx').on(
      t.stallId,
      sql`lower(${t.name})`,
      sql`lower(${t.presentation})`,
    ),
    index('products_stall_status_idx').on(t.stallId, t.status),
    index('products_category_idx').on(t.categoryId),
    index('products_search_name_trgm_idx').using('gin', t.searchName.op('gin_trgm_ops')),
  ],
).enableRLS();

export const productImages = pgTable(
  'product_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    path: text('path').notNull(),
    position: smallint('position').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: ahora('created_at'),
  },
  (t) => [
    check(
      'product_images_path_formato',
      sql`${t.path} ~ ${sql.raw(
        `'^puestos/${UUID_RE}/productos/${UUID_RE}/${UUID_RE}[.](webp|jpg|png)$'`,
      )}`,
    ),
    // FR-017: como máximo 3 imágenes (posiciones 1 a 3) y una sola principal.
    check('product_images_position_rango', sql`${t.position} between 1 and 3`),
    uniqueIndex('product_images_path_uidx').on(t.path),
    uniqueIndex('product_images_product_position_uidx').on(t.productId, t.position),
    uniqueIndex('product_images_principal_uidx')
      .on(t.productId)
      .where(sql`${t.isPrimary}`),
  ],
).enableRLS();
