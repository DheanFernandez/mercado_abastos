import { ESTADOS_PUESTO, type Horario } from '@mercado/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  pgView,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from '../../auth/infrastructure/schema.js';

// Tablas del módulo market (spec 002, data-model.md). Solo los repositorios de market/infrastructure
// las usan. Las FK hacia `users` son solo una red de seguridad del esquema (research R3, Complexity
// Tracking del plan): market nunca lee ni escribe `users`. RLS sin políticas en todas (001-R10).

const ahora = (nombre: string) => timestamp(nombre, { withTimezone: true }).notNull().defaultNow();
const fecha = (nombre: string) => timestamp(nombre, { withTimezone: true });
const ESTADOS_SQL = sql.raw(ESTADOS_PUESTO.map((estado) => `'${estado}'`).join(', '));

export const sectors = pgTable(
  'sectors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description'),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
  },
  (t) => [
    check('sectors_name_longitud', sql`char_length(${t.name}) between 2 and 50`),
    check('sectors_name_recortado', sql`${t.name} = btrim(${t.name})`),
    check(
      'sectors_description_longitud',
      sql`${t.description} is null or char_length(${t.description}) <= 200`,
    ),
    // FR-001: nombre único sin distinguir mayúsculas (los espacios extremos ya vienen recortados).
    uniqueIndex('sectors_name_uidx').on(sql`lower(${t.name})`),
  ],
).enableRLS();

export const stalls = pgTable(
  'stalls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    sectorId: uuid('sector_id')
      .notNull()
      .references(() => sectors.id, { onDelete: 'restrict' }),
    number: text('number').notNull(),
    status: text('status').notNull().default('INACTIVO'),
    merchantId: uuid('merchant_id').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
  },
  (t) => [
    uniqueIndex('stalls_code_uidx').on(t.code),
    uniqueIndex('stalls_sector_number_uidx').on(t.sectorId, t.number),
    check('stalls_code_formato', sql`${t.code} ~ '^[A-Z0-9-]{2,12}$'`),
    check('stalls_number_formato', sql`${t.number} ~ '^[A-Z0-9-]{1,10}$'`),
    check('stalls_status_valido', sql`${t.status} in (${ESTADOS_SQL})`),
    // FR-006: un puesto ACTIVO siempre tiene comerciante.
    check(
      'stalls_activo_con_comerciante',
      sql`${t.status} <> 'ACTIVO' or ${t.merchantId} is not null`,
    ),
    index('stalls_merchant_idx').on(t.merchantId),
  ],
).enableRLS();

export const stallStatusLog = pgTable(
  'stall_status_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    stallId: uuid('stall_id')
      .notNull()
      .references(() => stalls.id),
    fromStatus: text('from_status').notNull(),
    toStatus: text('to_status').notNull(),
    reason: text('reason'),
    cause: text('cause').notNull(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => users.id),
    occurredAt: ahora('occurred_at'),
  },
  (t) => [
    check('stall_status_log_from_valido', sql`${t.fromStatus} in (${ESTADOS_SQL})`),
    check('stall_status_log_to_valido', sql`${t.toStatus} in (${ESTADOS_SQL})`),
    check('stall_status_log_cambia', sql`${t.fromStatus} <> ${t.toStatus}`),
    check(
      'stall_status_log_reason_longitud',
      sql`${t.reason} is null or char_length(${t.reason}) between 5 and 500`,
    ),
    check('stall_status_log_cause_valida', sql`${t.cause} in ('ADMIN', 'DESASOCIACION')`),
    index('stall_status_log_stall_idx').on(t.stallId, t.occurredAt.desc()),
  ],
).enableRLS();

export const stallAssignments = pgTable(
  'stall_assignments',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    stallId: uuid('stall_id')
      .notNull()
      .references(() => stalls.id),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => users.id),
    startedAt: ahora('started_at'),
    assignedBy: uuid('assigned_by')
      .notNull()
      .references(() => users.id),
    startReason: text('start_reason'),
    endedAt: fecha('ended_at'),
    endedBy: uuid('ended_by').references(() => users.id),
    endReason: text('end_reason'),
  },
  (t) => [
    check(
      'stall_assignments_cierre_completo',
      sql`(${t.endedAt} is null) = (${t.endedBy} is null) and (${t.endedAt} is null) = (${t.endReason} is null)`,
    ),
    check(
      'stall_assignments_start_reason_longitud',
      sql`${t.startReason} is null or char_length(${t.startReason}) between 5 and 500`,
    ),
    check(
      'stall_assignments_end_reason_longitud',
      sql`${t.endReason} is null or char_length(${t.endReason}) between 5 and 500`,
    ),
    // FR-011, FR-015: como mucho una asociación vigente por puesto.
    uniqueIndex('stall_assignments_vigente_uidx')
      .on(t.stallId)
      .where(sql`${t.endedAt} is null`),
    index('stall_assignments_merchant_vigente_idx')
      .on(t.merchantId)
      .where(sql`${t.endedAt} is null`),
    index('stall_assignments_stall_idx').on(t.stallId, t.startedAt.desc()),
  ],
).enableRLS();

export const stores = pgTable(
  'stores',
  {
    stallId: uuid('stall_id')
      .primaryKey()
      .references(() => stalls.id),
    name: text('name').notNull(),
    description: text('description'),
    hours: jsonb('hours').$type<Horario>().notNull(),
    isOpen: boolean('is_open').notNull().default(false),
    imagePath: text('image_path'),
    updatedAt: ahora('updated_at'),
    updatedBy: uuid('updated_by').references(() => users.id),
  },
  (t) => [
    check('stores_name_longitud', sql`char_length(${t.name}) between 2 and 60`),
    check(
      'stores_description_longitud',
      sql`${t.description} is null or char_length(${t.description}) <= 500`,
    ),
    check(
      'stores_hours_siete_dias',
      sql`jsonb_typeof(${t.hours}) = 'array' and jsonb_array_length(${t.hours}) = 7`,
    ),
  ],
).enableRLS();

/**
 * Contrato público de `market` (specs 005+006, research R8): puestos ACTIVO con comerciante ACTIVA, con su
 * tienda y sector. La crea la migración a mano; `.existing()` evita que drizzle-kit la genere.
 */
export const vPuestosPublicos = pgView('v_puestos_publicos', {
  stallId: uuid('stall_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  imagePath: text('image_path'),
  sectorName: text('sector_name').notNull(),
}).existing();
