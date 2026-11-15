CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_name_longitud" CHECK (char_length("categories"."name") between 2 and 50),
	CONSTRAINT "categories_name_recortado" CHECK ("categories"."name" = btrim("categories"."name"))
);
--> statement-breakpoint
ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "product_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"path" text NOT NULL,
	"position" smallint NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_images_path_formato" CHECK ("product_images"."path" ~ '^puestos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/productos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](webp|jpg|png)$'),
	CONSTRAINT "product_images_position_rango" CHECK ("product_images"."position" between 1 and 3)
);
--> statement-breakpoint
ALTER TABLE "product_images" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stall_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"sale_mode" text NOT NULL,
	"presentation" text NOT NULL,
	"price_cents" integer NOT NULL,
	"status" text DEFAULT 'ACTIVO' NOT NULL,
	"stock" numeric(10, 3) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "products_name_longitud" CHECK (char_length("products"."name") between 2 and 80),
	CONSTRAINT "products_name_recortado" CHECK ("products"."name" = btrim("products"."name")),
	CONSTRAINT "products_description_longitud" CHECK ("products"."description" is null or char_length("products"."description") <= 500),
	CONSTRAINT "products_sale_mode_valido" CHECK ("products"."sale_mode" in ('POR_UNIDAD', 'POR_KILO')),
	CONSTRAINT "products_presentation_longitud" CHECK (char_length("products"."presentation") between 1 and 30),
	CONSTRAINT "products_presentation_recortada" CHECK ("products"."presentation" = btrim("products"."presentation")),
	CONSTRAINT "products_price_rango" CHECK ("products"."price_cents" > 0 and "products"."price_cents" <= 9999999),
	CONSTRAINT "products_status_valido" CHECK ("products"."status" in ('ACTIVO', 'INACTIVO')),
	CONSTRAINT "products_stock_no_negativo" CHECK ("products"."stock" >= 0),
	CONSTRAINT "products_stock_entero_por_unidad" CHECK ("products"."sale_mode" <> 'POR_UNIDAD' or "products"."stock" = trunc("products"."stock"))
);
--> statement-breakpoint
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_valida";--> statement-breakpoint
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_stall_id_stalls_id_fk" FOREIGN KEY ("stall_id") REFERENCES "public"."stalls"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_name_uidx" ON "categories" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "product_images_path_uidx" ON "product_images" USING btree ("path");--> statement-breakpoint
CREATE UNIQUE INDEX "product_images_product_position_uidx" ON "product_images" USING btree ("product_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "product_images_principal_uidx" ON "product_images" USING btree ("product_id") WHERE "product_images"."is_primary";--> statement-breakpoint
CREATE UNIQUE INDEX "products_stall_nombre_uidx" ON "products" USING btree ("stall_id",lower("name"),lower("presentation"));--> statement-breakpoint
CREATE INDEX "products_stall_status_idx" ON "products" USING btree ("stall_id","status");--> statement-breakpoint
CREATE INDEX "products_category_idx" ON "products" USING btree ("category_id");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_valida" CHECK ("audit_log"."action" in ('REGISTRO', 'LOGIN_OK', 'LOGIN_FALLIDO', 'LOGOUT', 'REFRESH_REUSO_DETECTADO', 'RECUPERACION_SOLICITADA', 'RECUPERACION_USADA', 'CONTRASENA_CAMBIADA', 'USUARIO_CREADO', 'ACTIVACION_ENVIADA', 'ACTIVACION_REENVIADA', 'CUENTA_ACTIVADA', 'USUARIO_CORREGIDO', 'ROL_CAMBIADO', 'CUENTA_SUSPENDIDA', 'CUENTA_REACTIVADA', 'ACCESO_DENEGADO', 'SECTOR_CREADO', 'SECTOR_EDITADO', 'SECTOR_ELIMINADO', 'PUESTO_CREADO', 'PUESTO_EDITADO', 'PUESTO_ESTADO_CAMBIADO', 'COMERCIANTE_ASOCIADO', 'COMERCIANTE_REASIGNADO', 'COMERCIANTE_DESASOCIADO', 'TIENDA_EDITADA', 'TIENDA_ABIERTA', 'TIENDA_CERRADA', 'CATEGORIA_CREADA', 'CATEGORIA_RENOMBRADA', 'CATEGORIA_ACTIVADA', 'CATEGORIA_DESACTIVADA', 'PRODUCTO_CREADO', 'PRODUCTO_ACTUALIZADO', 'PRODUCTO_DESACTIVADO', 'PRODUCTO_ACTIVADO', 'STOCK_AJUSTADO', 'IMAGEN_SUBIDA', 'IMAGEN_QUITADA'));
--> statement-breakpoint
-- Storage (spec 003, research R8): bucket público de imágenes de catálogo. Solo existe en Supabase; la BD
-- local de Docker no tiene el esquema `storage`, por eso el bloque se omite allí. Sin políticas sobre
-- storage.objects para anon/authenticated: la lectura va por la URL pública del bucket y la escritura solo
-- con la clave de servicio de la API o con la URL firmada de un solo objeto.
DO $$
BEGIN
	IF to_regclass('storage.buckets') IS NOT NULL THEN
		INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
		VALUES ('mercado-imagenes', 'mercado-imagenes', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
		ON CONFLICT (id) DO UPDATE
		SET public = EXCLUDED.public,
			file_size_limit = EXCLUDED.file_size_limit,
			allowed_mime_types = EXCLUDED.allowed_mime_types;
	END IF;
END
$$;
