CREATE TABLE "sectors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sectors_name_longitud" CHECK (char_length("sectors"."name") between 2 and 50),
	CONSTRAINT "sectors_name_recortado" CHECK ("sectors"."name" = btrim("sectors"."name")),
	CONSTRAINT "sectors_description_longitud" CHECK ("sectors"."description" is null or char_length("sectors"."description") <= 200)
);
--> statement-breakpoint
ALTER TABLE "sectors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "stall_assignments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stall_assignments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"stall_id" uuid NOT NULL,
	"merchant_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"assigned_by" uuid NOT NULL,
	"start_reason" text,
	"ended_at" timestamp with time zone,
	"ended_by" uuid,
	"end_reason" text,
	CONSTRAINT "stall_assignments_cierre_completo" CHECK (("stall_assignments"."ended_at" is null) = ("stall_assignments"."ended_by" is null) and ("stall_assignments"."ended_at" is null) = ("stall_assignments"."end_reason" is null)),
	CONSTRAINT "stall_assignments_start_reason_longitud" CHECK ("stall_assignments"."start_reason" is null or char_length("stall_assignments"."start_reason") between 5 and 500),
	CONSTRAINT "stall_assignments_end_reason_longitud" CHECK ("stall_assignments"."end_reason" is null or char_length("stall_assignments"."end_reason") between 5 and 500)
);
--> statement-breakpoint
ALTER TABLE "stall_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "stall_status_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stall_status_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"stall_id" uuid NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	"reason" text,
	"cause" text NOT NULL,
	"admin_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stall_status_log_from_valido" CHECK ("stall_status_log"."from_status" in ('ACTIVO', 'INACTIVO', 'SUSPENDIDO')),
	CONSTRAINT "stall_status_log_to_valido" CHECK ("stall_status_log"."to_status" in ('ACTIVO', 'INACTIVO', 'SUSPENDIDO')),
	CONSTRAINT "stall_status_log_cambia" CHECK ("stall_status_log"."from_status" <> "stall_status_log"."to_status"),
	CONSTRAINT "stall_status_log_reason_longitud" CHECK ("stall_status_log"."reason" is null or char_length("stall_status_log"."reason") between 5 and 500),
	CONSTRAINT "stall_status_log_cause_valida" CHECK ("stall_status_log"."cause" in ('ADMIN', 'DESASOCIACION'))
);
--> statement-breakpoint
ALTER TABLE "stall_status_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "stalls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"sector_id" uuid NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'INACTIVO' NOT NULL,
	"merchant_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stalls_code_formato" CHECK ("stalls"."code" ~ '^[A-Z0-9-]{2,12}$'),
	CONSTRAINT "stalls_number_formato" CHECK ("stalls"."number" ~ '^[A-Z0-9-]{1,10}$'),
	CONSTRAINT "stalls_status_valido" CHECK ("stalls"."status" in ('ACTIVO', 'INACTIVO', 'SUSPENDIDO')),
	CONSTRAINT "stalls_activo_con_comerciante" CHECK ("stalls"."status" <> 'ACTIVO' or "stalls"."merchant_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "stalls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "stores" (
	"stall_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"hours" jsonb NOT NULL,
	"is_open" boolean DEFAULT false NOT NULL,
	"image_path" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "stores_name_longitud" CHECK (char_length("stores"."name") between 2 and 60),
	CONSTRAINT "stores_description_longitud" CHECK ("stores"."description" is null or char_length("stores"."description") <= 500),
	CONSTRAINT "stores_hours_siete_dias" CHECK (jsonb_typeof("stores"."hours") = 'array' and jsonb_array_length("stores"."hours") = 7)
);
--> statement-breakpoint
ALTER TABLE "stores" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_valida";--> statement-breakpoint
ALTER TABLE "stall_assignments" ADD CONSTRAINT "stall_assignments_stall_id_stalls_id_fk" FOREIGN KEY ("stall_id") REFERENCES "public"."stalls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stall_assignments" ADD CONSTRAINT "stall_assignments_merchant_id_users_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stall_assignments" ADD CONSTRAINT "stall_assignments_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stall_assignments" ADD CONSTRAINT "stall_assignments_ended_by_users_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stall_status_log" ADD CONSTRAINT "stall_status_log_stall_id_stalls_id_fk" FOREIGN KEY ("stall_id") REFERENCES "public"."stalls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stall_status_log" ADD CONSTRAINT "stall_status_log_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stalls" ADD CONSTRAINT "stalls_sector_id_sectors_id_fk" FOREIGN KEY ("sector_id") REFERENCES "public"."sectors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stalls" ADD CONSTRAINT "stalls_merchant_id_users_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_stall_id_stalls_id_fk" FOREIGN KEY ("stall_id") REFERENCES "public"."stalls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sectors_name_uidx" ON "sectors" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "stall_assignments_vigente_uidx" ON "stall_assignments" USING btree ("stall_id") WHERE "stall_assignments"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "stall_assignments_merchant_vigente_idx" ON "stall_assignments" USING btree ("merchant_id") WHERE "stall_assignments"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "stall_assignments_stall_idx" ON "stall_assignments" USING btree ("stall_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "stall_status_log_stall_idx" ON "stall_status_log" USING btree ("stall_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "stalls_code_uidx" ON "stalls" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "stalls_sector_number_uidx" ON "stalls" USING btree ("sector_id","number");--> statement-breakpoint
CREATE INDEX "stalls_merchant_idx" ON "stalls" USING btree ("merchant_id");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_valida" CHECK ("audit_log"."action" in ('REGISTRO', 'LOGIN_OK', 'LOGIN_FALLIDO', 'LOGOUT', 'REFRESH_REUSO_DETECTADO', 'RECUPERACION_SOLICITADA', 'RECUPERACION_USADA', 'CONTRASENA_CAMBIADA', 'USUARIO_CREADO', 'ACTIVACION_ENVIADA', 'ACTIVACION_REENVIADA', 'CUENTA_ACTIVADA', 'USUARIO_CORREGIDO', 'ROL_CAMBIADO', 'CUENTA_SUSPENDIDA', 'CUENTA_REACTIVADA', 'ACCESO_DENEGADO', 'SECTOR_CREADO', 'SECTOR_EDITADO', 'SECTOR_ELIMINADO', 'PUESTO_CREADO', 'PUESTO_EDITADO', 'PUESTO_ESTADO_CAMBIADO', 'COMERCIANTE_ASOCIADO', 'COMERCIANTE_REASIGNADO', 'COMERCIANTE_DESASOCIADO', 'TIENDA_EDITADA', 'TIENDA_ABIERTA', 'TIENDA_CERRADA'));