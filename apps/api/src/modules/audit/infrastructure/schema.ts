import { ACCIONES_AUDITORIA } from '@mercado/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  inet,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

// Tabla del módulo audit (RB-12, data-model.md). Solo AuditLogRepository la usa.
// La migración añade a mano los triggers que la hacen de solo inserción (FR-036, research R6).

const ACCIONES_SQL = sql.raw(ACCIONES_AUDITORIA.map((accion) => `'${accion}'`).join(', '));

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    // Sin FK: el registro debe sobrevivir a cualquier cambio en users.
    actorId: uuid('actor_id'),
    actorRole: text('actor_role'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    ip: inet('ip'),
    result: text('result').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    requestId: text('request_id'),
  },
  (t) => [
    check('audit_log_action_valida', sql`${t.action} in (${ACCIONES_SQL})`),
    check('audit_log_result_valido', sql`${t.result} in ('OK', 'RECHAZADO')`),
    index('audit_log_occurred_at_idx').on(t.occurredAt),
    // Respaldo del bloqueo por email (research R5) y consultas por entidad.
    index('audit_log_action_entity_idx').on(t.action, t.entityId, t.occurredAt.desc()),
  ],
).enableRLS();
