import { CREADO_VIA, ESTADOS_CUENTA, ROLES } from '@mercado/shared';
import { sql } from 'drizzle-orm';
import {
  char,
  check,
  index,
  inet,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { ACCIONES_ESTADO, MOTIVOS_REVOCACION, PROPOSITOS_TOKEN } from '../domain/catalogos.js';

// Tablas del módulo auth (data-model.md). Solo los repositorios de auth/infrastructure las usan.
// RLS habilitado sin políticas en todas: la clave anon de Supabase no puede leerlas (research R10).

const ahora = (nombre: string) => timestamp(nombre, { withTimezone: true }).notNull().defaultNow();
const fecha = (nombre: string) => timestamp(nombre, { withTimezone: true });

export const userRole = pgEnum('user_role', ROLES);
export const accountStatus = pgEnum('account_status', ESTADOS_CUENTA);
export const createdVia = pgEnum('created_via', CREADO_VIA);
export const tokenPurpose = pgEnum('token_purpose', PROPOSITOS_TOKEN);
export const revokeReason = pgEnum('revoke_reason', MOTIVOS_REVOCACION);
export const statusAction = pgEnum('status_action', ACCIONES_ESTADO);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    role: userRole('role').notNull(),
    status: accountStatus('status').notNull(),
    passwordHash: text('password_hash'),
    createdVia: createdVia('created_via').notNull(),
    createdBy: uuid('created_by').references((): AnyPgColumn => users.id),
    createdAt: ahora('created_at'),
    updatedAt: ahora('updated_at'),
    activatedAt: fecha('activated_at'),
    passwordChangedAt: fecha('password_changed_at'),
  },
  (t) => [
    // FR-003: el email se guarda ya normalizado; así UNIQUE(email) no distingue mayúsculas.
    check('users_email_normalizado', sql`${t.email} = lower(btrim(${t.email}))`),
    check('users_name_longitud', sql`char_length(${t.name}) between 2 and 100`),
    check('users_phone_formato', sql`${t.phone} ~ '^9[0-9]{8}$'`),
    // FR-002: ACTIVA siempre con contraseña; PENDIENTE_ACTIVACION nunca.
    check(
      'users_activa_con_contrasena',
      sql`${t.status} <> 'ACTIVA' or ${t.passwordHash} is not null`,
    ),
    check(
      'users_pendiente_sin_contrasena',
      sql`${t.status} <> 'PENDIENTE_ACTIVACION' or ${t.passwordHash} is null`,
    ),
    // FR-022: el admin no crea clientes. FR-004/FR-006: el registro solo crea clientes.
    check(
      'users_cliente_autorregistro',
      sql`${t.role} <> 'CLIENTE' or ${t.createdVia} = 'AUTORREGISTRO'`,
    ),
    check(
      'users_autorregistro_cliente',
      sql`${t.createdVia} <> 'AUTORREGISTRO' or ${t.role} = 'CLIENTE'`,
    ),
    index('users_role_status_idx').on(t.role, t.status),
  ],
).enableRLS();

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: ahora('created_at'),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull(),
    idleTimeoutSeconds: integer('idle_timeout_seconds').notNull(),
    absoluteExpiresAt: timestamp('absolute_expires_at', { withTimezone: true }).notNull(),
    revokedAt: fecha('revoked_at'),
    revokeReason: revokeReason('revoke_reason'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [
    check('auth_sessions_idle_positivo', sql`${t.idleTimeoutSeconds} > 0`),
    check(
      'auth_sessions_revocacion_con_motivo',
      sql`(${t.revokedAt} is null) = (${t.revokeReason} is null)`,
    ),
    check('auth_sessions_user_agent_longitud', sql`char_length(${t.userAgent}) <= 300`),
    // Revocar todas las sesiones abiertas de un usuario (FR-016).
    index('auth_sessions_user_abiertas_idx')
      .on(t.userId)
      .where(sql`${t.revokedAt} is null`),
  ],
).enableRLS();

export const authRefreshTokens = pgTable(
  'auth_refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => authSessions.id),
    // SHA-256 en hex: el token en claro nunca se guarda.
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    createdAt: ahora('created_at'),
    rotatedAt: fecha('rotated_at'),
    replacedById: uuid('replaced_by_id').references((): AnyPgColumn => authRefreshTokens.id),
  },
  (t) => [
    check('auth_refresh_tokens_hash_hex', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    // Como mucho un refresh token vigente por sesión (research R2).
    uniqueIndex('auth_refresh_tokens_vigente_uidx')
      .on(t.sessionId)
      .where(sql`${t.rotatedAt} is null`),
    index('auth_refresh_tokens_session_idx').on(t.sessionId),
  ],
).enableRLS();

export const authOneTimeTokens = pgTable(
  'auth_one_time_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    purpose: tokenPurpose('purpose').notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    sentTo: text('sent_to').notNull(),
    createdAt: ahora('created_at'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: fecha('used_at'),
    invalidatedAt: fecha('invalidated_at'),
  },
  (t) => [
    check('auth_one_time_tokens_hash_hex', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    // FR-018, FR-021a: solo el último enlace emitido por usuario y propósito es válido.
    uniqueIndex('auth_one_time_tokens_vigente_uidx')
      .on(t.userId, t.purpose)
      .where(sql`${t.usedAt} is null and ${t.invalidatedAt} is null`),
  ],
).enableRLS();

export const accountStatusLog = pgTable(
  'account_status_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    action: statusAction('action').notNull(),
    reason: text('reason').notNull(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => users.id),
    createdAt: ahora('created_at'),
  },
  (t) => [
    check('account_status_log_reason_longitud', sql`char_length(${t.reason}) between 5 and 500`),
    // FR-026: un admin no se suspende ni se reactiva a sí mismo.
    check('account_status_log_no_propio', sql`${t.adminId} <> ${t.userId}`),
    index('account_status_log_user_idx').on(t.userId, t.createdAt),
  ],
).enableRLS();
