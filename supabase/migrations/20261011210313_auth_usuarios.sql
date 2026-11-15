CREATE TYPE "public"."account_status" AS ENUM('PENDIENTE_ACTIVACION', 'ACTIVA', 'SUSPENDIDA');--> statement-breakpoint
CREATE TYPE "public"."created_via" AS ENUM('AUTORREGISTRO', 'ADMIN', 'SEED');--> statement-breakpoint
CREATE TYPE "public"."revoke_reason" AS ENUM('LOGOUT', 'REUSO_REFRESH', 'RESTABLECIMIENTO', 'CAMBIO_CONTRASENA', 'CAMBIO_ROL', 'SUSPENSION');--> statement-breakpoint
CREATE TYPE "public"."status_action" AS ENUM('SUSPENDER', 'REACTIVAR');--> statement-breakpoint
CREATE TYPE "public"."token_purpose" AS ENUM('ACTIVACION', 'RECUPERACION');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('CLIENTE', 'COMERCIANTE', 'REPARTIDOR', 'ADMIN');--> statement-breakpoint
CREATE TABLE "account_status_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"action" "status_action" NOT NULL,
	"reason" text NOT NULL,
	"admin_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_status_log_reason_longitud" CHECK (char_length("account_status_log"."reason") between 5 and 500),
	CONSTRAINT "account_status_log_no_propio" CHECK ("account_status_log"."admin_id" <> "account_status_log"."user_id")
);
--> statement-breakpoint
ALTER TABLE "account_status_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "auth_one_time_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" "token_purpose" NOT NULL,
	"token_hash" char(64) NOT NULL,
	"sent_to" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"invalidated_at" timestamp with time zone,
	CONSTRAINT "auth_one_time_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "auth_one_time_tokens_hash_hex" CHECK ("auth_one_time_tokens"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "auth_one_time_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "auth_refresh_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"token_hash" char(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone,
	"replaced_by_id" uuid,
	CONSTRAINT "auth_refresh_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "auth_refresh_tokens_hash_hex" CHECK ("auth_refresh_tokens"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "auth_refresh_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL,
	"idle_timeout_seconds" integer NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoke_reason" "revoke_reason",
	"ip" "inet",
	"user_agent" text,
	CONSTRAINT "auth_sessions_idle_positivo" CHECK ("auth_sessions"."idle_timeout_seconds" > 0),
	CONSTRAINT "auth_sessions_revocacion_con_motivo" CHECK (("auth_sessions"."revoked_at" is null) = ("auth_sessions"."revoke_reason" is null)),
	CONSTRAINT "auth_sessions_user_agent_longitud" CHECK (char_length("auth_sessions"."user_agent") <= 300)
);
--> statement-breakpoint
ALTER TABLE "auth_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"role" "user_role" NOT NULL,
	"status" "account_status" NOT NULL,
	"password_hash" text,
	"created_via" "created_via" NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_at" timestamp with time zone,
	"password_changed_at" timestamp with time zone,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_email_normalizado" CHECK ("users"."email" = lower(btrim("users"."email"))),
	CONSTRAINT "users_name_longitud" CHECK (char_length("users"."name") between 2 and 100),
	CONSTRAINT "users_phone_formato" CHECK ("users"."phone" ~ '^9[0-9]{8}$'),
	CONSTRAINT "users_activa_con_contrasena" CHECK ("users"."status" <> 'ACTIVA' or "users"."password_hash" is not null),
	CONSTRAINT "users_pendiente_sin_contrasena" CHECK ("users"."status" <> 'PENDIENTE_ACTIVACION' or "users"."password_hash" is null),
	CONSTRAINT "users_cliente_autorregistro" CHECK ("users"."role" <> 'CLIENTE' or "users"."created_via" = 'AUTORREGISTRO'),
	CONSTRAINT "users_autorregistro_cliente" CHECK ("users"."created_via" <> 'AUTORREGISTRO' or "users"."role" = 'CLIENTE')
);
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid,
	"actor_role" text,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"ip" "inet",
	"result" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"request_id" text,
	CONSTRAINT "audit_log_action_valida" CHECK ("audit_log"."action" in ('REGISTRO', 'LOGIN_OK', 'LOGIN_FALLIDO', 'LOGOUT', 'REFRESH_REUSO_DETECTADO', 'RECUPERACION_SOLICITADA', 'RECUPERACION_USADA', 'CONTRASENA_CAMBIADA', 'USUARIO_CREADO', 'ACTIVACION_ENVIADA', 'ACTIVACION_REENVIADA', 'CUENTA_ACTIVADA', 'USUARIO_CORREGIDO', 'ROL_CAMBIADO', 'CUENTA_SUSPENDIDA', 'CUENTA_REACTIVADA', 'ACCESO_DENEGADO')),
	CONSTRAINT "audit_log_result_valido" CHECK ("audit_log"."result" in ('OK', 'RECHAZADO'))
);
--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account_status_log" ADD CONSTRAINT "account_status_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_status_log" ADD CONSTRAINT "account_status_log_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_one_time_tokens" ADD CONSTRAINT "auth_one_time_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_refresh_tokens" ADD CONSTRAINT "auth_refresh_tokens_session_id_auth_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."auth_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_refresh_tokens" ADD CONSTRAINT "auth_refresh_tokens_replaced_by_id_auth_refresh_tokens_id_fk" FOREIGN KEY ("replaced_by_id") REFERENCES "public"."auth_refresh_tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_status_log_user_idx" ON "account_status_log" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_one_time_tokens_vigente_uidx" ON "auth_one_time_tokens" USING btree ("user_id","purpose") WHERE "auth_one_time_tokens"."used_at" is null and "auth_one_time_tokens"."invalidated_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_refresh_tokens_vigente_uidx" ON "auth_refresh_tokens" USING btree ("session_id") WHERE "auth_refresh_tokens"."rotated_at" is null;--> statement-breakpoint
CREATE INDEX "auth_refresh_tokens_session_idx" ON "auth_refresh_tokens" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_abiertas_idx" ON "auth_sessions" USING btree ("user_id") WHERE "auth_sessions"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "users_role_status_idx" ON "users" USING btree ("role","status");--> statement-breakpoint
CREATE INDEX "audit_log_occurred_at_idx" ON "audit_log" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "audit_log_action_entity_idx" ON "audit_log" USING btree ("action","entity_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint

-- Añadido a mano (research R6, FR-036): audit_log es de solo inserción. Rechaza UPDATE y DELETE por
-- fila y TRUNCATE por sentencia, también para el propietario de la tabla. drizzle-kit no genera
-- funciones ni triggers.
CREATE FUNCTION "public"."audit_log_inmutable"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'audit_log es de solo inserción'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "audit_log_sin_update_delete"
  BEFORE UPDATE OR DELETE ON "public"."audit_log"
  FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_inmutable"();--> statement-breakpoint
CREATE TRIGGER "audit_log_sin_truncate"
  BEFORE TRUNCATE ON "public"."audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION "public"."audit_log_inmutable"();
