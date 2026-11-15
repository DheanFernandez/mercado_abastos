-- Specs 005+006: marketplace público, carrito y pedidos. Migración ADITIVA (ADR-006): objetos nuevos y una
-- columna generada en `products`; no altera ni borra datos. Las tablas las genera drizzle-kit; lo demás
-- (extensiones, búsqueda, vista, triggers, funciones y privilegios) se añade a mano en este mismo archivo.

-- Búsqueda sin mayúsculas ni tildes (research R9). Las extensiones van en el esquema `extensions`, como
-- en Supabase; en la BD local de Docker se crean ahí.
CREATE SCHEMA IF NOT EXISTS extensions;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;--> statement-breakpoint
-- `unaccent()` no es IMMUTABLE y no sirve en columnas generadas ni en índices: se envuelve (patrón habitual).
CREATE FUNCTION "public"."normalizar_busqueda"(texto text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  SET search_path = ''
AS $$ SELECT lower(extensions.unaccent('extensions.unaccent'::regdictionary, texto)) $$;--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sub_order_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_name" text NOT NULL,
	"sale_mode" text NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"quantity" numeric(10, 3) NOT NULL,
	"subtotal_cents" integer NOT NULL,
	CONSTRAINT "order_items_sale_mode_valido" CHECK ("order_items"."sale_mode" in ('POR_UNIDAD', 'POR_KILO')),
	CONSTRAINT "order_items_precio_positivo" CHECK ("order_items"."unit_price_cents" > 0),
	CONSTRAINT "order_items_subtotal_positivo" CHECK ("order_items"."subtotal_cents" > 0),
	CONSTRAINT "order_items_quantity_positiva" CHECK ("order_items"."quantity" > 0),
	CONSTRAINT "order_items_quantity_por_modo" CHECK (("order_items"."sale_mode" = 'POR_UNIDAD' and "order_items"."quantity" = trunc("order_items"."quantity")) or ("order_items"."sale_mode" = 'POR_KILO' and "order_items"."quantity" >= 0.25 and ("order_items"."quantity" * 4) = trunc("order_items"."quantity" * 4)))
);
--> statement-breakpoint
ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer_name" text NOT NULL,
	"total_cents" bigint NOT NULL,
	"payment_status" text DEFAULT 'NO_APLICA' NOT NULL,
	"delivery_method" text DEFAULT 'RECOJO' NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_total_positivo" CHECK ("orders"."total_cents" > 0),
	CONSTRAINT "orders_payment_status_valido" CHECK ("orders"."payment_status" in ('NO_APLICA')),
	CONSTRAINT "orders_delivery_method_valido" CHECK ("orders"."delivery_method" in ('RECOJO'))
);
--> statement-breakpoint
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sub_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"stall_id" uuid NOT NULL,
	"stall_code" text NOT NULL,
	"stall_name" text NOT NULL,
	"status" text DEFAULT 'PENDIENTE' NOT NULL,
	"subtotal_cents" bigint NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sub_orders_status_valido" CHECK ("sub_orders"."status" in ('PENDIENTE', 'ACEPTADO', 'LISTO', 'ENTREGADO', 'CANCELADO', 'RECHAZADO')),
	CONSTRAINT "sub_orders_subtotal_positivo" CHECK ("sub_orders"."subtotal_cents" > 0),
	CONSTRAINT "sub_orders_reason_longitud" CHECK ("sub_orders"."reason" is null or char_length("sub_orders"."reason") between 5 and 200),
	CONSTRAINT "sub_orders_reason_solo_rechazo" CHECK (("sub_orders"."status" = 'RECHAZADO') = ("sub_orders"."reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "sub_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_movements_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"product_id" uuid NOT NULL,
	"type" text NOT NULL,
	"quantity" numeric(10, 3) NOT NULL,
	"stock_before" numeric(10, 3) NOT NULL,
	"stock_after" numeric(10, 3) NOT NULL,
	"reason" text NOT NULL,
	"sub_order_id" uuid,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_type_valido" CHECK ("stock_movements"."type" in ('DESCUENTO', 'DEVOLUCION')),
	CONSTRAINT "stock_movements_quantity_positiva" CHECK ("stock_movements"."quantity" > 0),
	CONSTRAINT "stock_movements_after_no_negativo" CHECK ("stock_movements"."stock_after" >= 0),
	CONSTRAINT "stock_movements_coherente" CHECK (("stock_movements"."type" = 'DESCUENTO' and "stock_movements"."stock_after" = "stock_movements"."stock_before" - "stock_movements"."quantity") or ("stock_movements"."type" = 'DEVOLUCION' and "stock_movements"."stock_after" = "stock_movements"."stock_before" + "stock_movements"."quantity")),
	CONSTRAINT "stock_movements_reason_longitud" CHECK (char_length("stock_movements"."reason") between 3 and 300)
);
--> statement-breakpoint
ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_valida";--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "search_name" text GENERATED ALWAYS AS (normalizar_busqueda(name)) STORED;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_sub_order_id_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."sub_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD CONSTRAINT "sub_orders_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD CONSTRAINT "sub_orders_stall_id_stalls_id_fk" FOREIGN KEY ("stall_id") REFERENCES "public"."stalls"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_sub_order_id_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."sub_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "order_items_sub_order_product_uidx" ON "order_items" USING btree ("sub_order_id","product_id");--> statement-breakpoint
CREATE INDEX "order_items_product_idx" ON "order_items" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_idempotencia_uidx" ON "orders" USING btree ("customer_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "orders_cliente_idx" ON "orders" USING btree ("customer_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_fecha_idx" ON "orders" USING btree ("created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "sub_orders_order_stall_uidx" ON "sub_orders" USING btree ("order_id","stall_id");--> statement-breakpoint
CREATE INDEX "sub_orders_puesto_idx" ON "sub_orders" USING btree ("stall_id","status","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sub_orders_order_idx" ON "sub_orders" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "stock_movements_product_idx" ON "stock_movements" USING btree ("product_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "stock_movements_sub_order_idx" ON "stock_movements" USING btree ("sub_order_id");--> statement-breakpoint
CREATE INDEX "products_search_name_trgm_idx" ON "products" USING gin ("search_name" extensions.gin_trgm_ops);--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_valida" CHECK ("audit_log"."action" in ('REGISTRO', 'LOGIN_OK', 'LOGIN_FALLIDO', 'LOGOUT', 'REFRESH_REUSO_DETECTADO', 'RECUPERACION_SOLICITADA', 'RECUPERACION_USADA', 'CONTRASENA_CAMBIADA', 'USUARIO_CREADO', 'ACTIVACION_ENVIADA', 'ACTIVACION_REENVIADA', 'CUENTA_ACTIVADA', 'USUARIO_CORREGIDO', 'ROL_CAMBIADO', 'CUENTA_SUSPENDIDA', 'CUENTA_REACTIVADA', 'ACCESO_DENEGADO', 'SECTOR_CREADO', 'SECTOR_EDITADO', 'SECTOR_ELIMINADO', 'PUESTO_CREADO', 'PUESTO_EDITADO', 'PUESTO_ESTADO_CAMBIADO', 'COMERCIANTE_ASOCIADO', 'COMERCIANTE_REASIGNADO', 'COMERCIANTE_DESASOCIADO', 'TIENDA_EDITADA', 'TIENDA_ABIERTA', 'TIENDA_CERRADA', 'CATEGORIA_CREADA', 'CATEGORIA_RENOMBRADA', 'CATEGORIA_ACTIVADA', 'CATEGORIA_DESACTIVADA', 'PRODUCTO_CREADO', 'PRODUCTO_ACTUALIZADO', 'PRODUCTO_DESACTIVADO', 'PRODUCTO_ACTIVADO', 'STOCK_AJUSTADO', 'IMAGEN_SUBIDA', 'IMAGEN_QUITADA', 'PEDIDO_CREADO', 'SUBPEDIDO_ACEPTADO', 'SUBPEDIDO_RECHAZADO', 'SUBPEDIDO_LISTO', 'SUBPEDIDO_ENTREGADO', 'PEDIDO_CANCELADO', 'STOCK_DESCONTADO', 'STOCK_DEVUELTO'));
--> statement-breakpoint
-- Contrato público de `market` (research R8): qué puestos ve el marketplace. `catalog` la une a `products`
-- sin tocar `stalls` ni `users`. Solo la lee la API (se revoca a anon/authenticated más abajo).
CREATE VIEW "public"."v_puestos_publicos" AS
SELECT s.id AS stall_id, s.code, st.name, st.description, st.image_path, sec.name AS sector_name
FROM "public"."stalls" s
JOIN "public"."stores" st ON st.stall_id = s.id
JOIN "public"."sectors" sec ON sec.id = s.sector_id
JOIN "public"."users" u ON u.id = s.merchant_id
WHERE s.status = 'ACTIVO' AND u.status = 'ACTIVA';--> statement-breakpoint

-- stock_movements no admite UPDATE ni DELETE (registro de solo inserción, como audit_log). No bloquea
-- TRUNCATE a propósito: las pruebas de otras specs vacían `products` y `users` con CASCADE.
CREATE FUNCTION "public"."stock_movements_inmutable"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements es de solo inserción'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "stock_movements_sin_update_delete"
  BEFORE UPDATE OR DELETE ON "public"."stock_movements"
  FOR EACH ROW EXECUTE FUNCTION "public"."stock_movements_inmutable"();--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Funciones atómicas (research R1 a R5). SECURITY DEFINER con search_path fijo; EXECUTE cerrado a
-- PUBLIC, anon y authenticated al final. Las llama la API por su conexión de servidor.
-- Los errores de negocio son excepciones P0001 cuyo mensaje es el código y cuyo DETAIL es JSON; al
-- lanzarse, PostgreSQL revierte todo lo hecho en la llamada (RB-03: todo o nada).
-- ---------------------------------------------------------------------------------------------

-- Auditoría escrita desde SQL (research R11). La misma forma que valida DETALLES_POR_ACCION en TypeScript.
CREATE FUNCTION "public"."auditar_desde_sql"(
  p_actor_id uuid, p_accion text, p_entidad_tipo text, p_entidad_id text, p_detalles jsonb, p_ctx jsonb
) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_rol text;
  v_ip inet;
BEGIN
  SELECT role::text INTO v_rol FROM users WHERE id = p_actor_id;
  BEGIN
    v_ip := nullif(p_ctx ->> 'ip', '')::inet;
  EXCEPTION WHEN others THEN
    v_ip := NULL;
  END;
  INSERT INTO audit_log (actor_id, actor_role, action, entity_type, entity_id, ip, result, details, request_id)
  VALUES (p_actor_id, v_rol, p_accion, p_entidad_tipo, p_entidad_id, v_ip, 'OK', p_detalles,
          nullif(left(coalesce(p_ctx ->> 'requestId', ''), 100), ''));
END;
$$;--> statement-breakpoint

-- Descuento atómico condicional de un producto (RB-03, constitución IV). El llamador ya bloqueó la fila
-- del producto (en orden de id); 0 filas afectadas lanza STOCK_INSUFICIENTE y revierte la transacción.
CREATE FUNCTION "public"."inventario_descontar"(
  p_producto_id uuid, p_cantidad numeric, p_subpedido_id uuid, p_actor_id uuid, p_motivo text, p_ctx jsonb
) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_antes numeric;
  v_despues numeric;
  v_sub record;
BEGIN
  UPDATE products
     SET stock = stock - p_cantidad, updated_at = now()
   WHERE id = p_producto_id AND stock >= p_cantidad
  RETURNING stock + p_cantidad, stock INTO v_antes, v_despues;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STOCK_INSUFICIENTE' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('productos', jsonb_build_array(
        jsonb_build_object('productId', p_producto_id))) ::text;
  END IF;
  SELECT id, order_id, stall_id INTO v_sub FROM sub_orders WHERE id = p_subpedido_id;
  INSERT INTO stock_movements (product_id, type, quantity, stock_before, stock_after, reason, sub_order_id, actor_id)
  VALUES (p_producto_id, 'DESCUENTO', p_cantidad, v_antes, v_despues, p_motivo, p_subpedido_id, p_actor_id);
  PERFORM auditar_desde_sql(p_actor_id, 'STOCK_DESCONTADO', 'PRODUCTO', p_producto_id::text,
    jsonb_build_object('puestoId', v_sub.stall_id, 'pedidoId', v_sub.order_id, 'subpedidoId', v_sub.id,
      'cantidad', p_cantidad::numeric(10, 3)::text, 'anterior', v_antes::numeric(10, 3)::text,
      'nuevo', v_despues::numeric(10, 3)::text), p_ctx);
END;
$$;--> statement-breakpoint

CREATE FUNCTION "public"."inventario_devolver"(
  p_producto_id uuid, p_cantidad numeric, p_subpedido_id uuid, p_actor_id uuid, p_motivo text, p_causa text,
  p_ctx jsonb
) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_antes numeric;
  v_despues numeric;
  v_sub record;
BEGIN
  UPDATE products
     SET stock = stock + p_cantidad, updated_at = now()
   WHERE id = p_producto_id
  RETURNING stock - p_cantidad, stock INTO v_antes, v_despues;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  SELECT id, order_id, stall_id INTO v_sub FROM sub_orders WHERE id = p_subpedido_id;
  INSERT INTO stock_movements (product_id, type, quantity, stock_before, stock_after, reason, sub_order_id, actor_id)
  VALUES (p_producto_id, 'DEVOLUCION', p_cantidad, v_antes, v_despues, p_motivo, p_subpedido_id, p_actor_id);
  PERFORM auditar_desde_sql(p_actor_id, 'STOCK_DEVUELTO', 'PRODUCTO', p_producto_id::text,
    jsonb_build_object('puestoId', v_sub.stall_id, 'pedidoId', v_sub.order_id, 'subpedidoId', v_sub.id,
      'cantidad', p_cantidad::numeric(10, 3)::text, 'anterior', v_antes::numeric(10, 3)::text,
      'nuevo', v_despues::numeric(10, 3)::text, 'causa', p_causa), p_ctx);
END;
$$;--> statement-breakpoint

-- crear_pedido (research R3 y R5). p_items = [{ "product_id": uuid, "quantity": "0.250" }].
CREATE FUNCTION "public"."crear_pedido"(
  p_cliente_id uuid, p_idempotency_key uuid, p_items jsonb, p_ctx jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_agrupadas jsonb;
  v_hash text;
  v_existente record;
  v_cliente record;
  v_lineas jsonb;
  v_calc jsonb := '[]'::jsonb;
  v_invalidos jsonb := '[]'::jsonb;
  v_no_disponibles jsonb := '[]'::jsonb;
  v_sin_stock jsonb := '[]'::jsonb;
  e jsonb;
  v_qty numeric;
  v_precio int;
  v_sub int;
  v_total bigint := 0;
  v_mensaje text;
  v_pedido_id uuid;
  v_sub_id uuid;
  v_n_sub int;
  v_n_lineas int;
  v_ids uuid[];
BEGIN
  -- 1. Dos peticiones con la misma clave se serializan: la segunda verá el pedido de la primera.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_cliente_id::text || ':' || p_idempotency_key::text, 0));

  -- 2. Normalizar la entrada: líneas por producto (sumando repetidas) y su posición original.
  BEGIN
    IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'forma' USING ERRCODE = '22023';
    END IF;
    SELECT jsonb_agg(jsonb_build_object('product_id', g.product_id, 'qty', g.qty, 'idx', g.idx)
                     ORDER BY g.product_id)
      INTO v_agrupadas
      FROM (
        SELECT x.product_id, sum(x.quantity) AS qty, min(o.ord) - 1 AS idx
          FROM jsonb_array_elements(p_items) WITH ORDINALITY AS o(elem, ord),
               LATERAL jsonb_to_record(o.elem) AS x(product_id uuid, quantity numeric)
         GROUP BY x.product_id
      ) g;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'VALIDACION' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('campos', jsonb_build_array(
        jsonb_build_object('campo', 'items', 'mensaje', 'Los productos del pedido no son válidos.')))::text;
  END;
  v_n_lineas := coalesce(jsonb_array_length(v_agrupadas), 0);
  IF v_n_lineas < 1 OR v_n_lineas > 50 THEN
    RAISE EXCEPTION 'VALIDACION' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('campos', jsonb_build_array(
        jsonb_build_object('campo', 'items', 'mensaje', 'El pedido admite de 1 a 50 productos distintos.')))::text;
  END IF;
  SELECT md5(string_agg((a ->> 'product_id') || ':' || ((a ->> 'qty')::numeric(10, 3))::text, ','
                        ORDER BY a ->> 'product_id'))
    INTO v_hash FROM jsonb_array_elements(v_agrupadas) a;

  -- 3. Idempotencia.
  SELECT id, request_hash INTO v_existente
    FROM orders WHERE customer_id = p_cliente_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existente.request_hash = v_hash THEN
      RETURN jsonb_build_object('order_id', v_existente.id, 'reutilizado', true);
    END IF;
    RAISE EXCEPTION 'OPERACION_NO_PERMITIDA' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('regla', 'CLAVE_IDEMPOTENCIA_REUTILIZADA')::text;
  END IF;

  SELECT name, role::text AS rol, status::text AS estado INTO v_cliente FROM users WHERE id = p_cliente_id;
  IF NOT FOUND OR v_cliente.rol <> 'CLIENTE' OR v_cliente.estado <> 'ACTIVA' THEN
    RAISE EXCEPTION 'ACCESO_DENEGADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;

  -- 4. Bloquear los productos EN ORDEN DE ID (sin interbloqueos entre pedidos concurrentes).
  SELECT array_agg((a ->> 'product_id')::uuid) INTO v_ids FROM jsonb_array_elements(v_agrupadas) a;
  PERFORM 1 FROM products WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;

  SELECT jsonb_agg(jsonb_build_object(
           'product_id', l.product_id, 'idx', l.idx, 'qty', l.qty,
           'existe', p.id IS NOT NULL, 'name', p.name, 'mode', p.sale_mode, 'price', p.price_cents,
           'stall_id', p.stall_id, 'stock', p.stock, 'activo', p.status = 'ACTIVO',
           'visible', vp.stall_id IS NOT NULL) ORDER BY l.product_id)
    INTO v_lineas
    FROM (SELECT (a ->> 'product_id')::uuid AS product_id, (a ->> 'qty')::numeric AS qty,
                 (a ->> 'idx')::int AS idx
            FROM jsonb_array_elements(v_agrupadas) a) l
    LEFT JOIN products p ON p.id = l.product_id
    LEFT JOIN v_puestos_publicos vp ON vp.stall_id = p.stall_id;

  -- 5. Validar sin escribir nada y acumular TODOS los afectados de cada categoría.
  FOR e IN SELECT * FROM jsonb_array_elements(v_lineas) LOOP
    v_qty := (e ->> 'qty')::numeric;
    v_mensaje := NULL;
    IF v_qty <= 0 OR v_qty > 100 OR v_qty <> round(v_qty, 3) THEN
      v_mensaje := 'La cantidad debe estar entre 0.001 y 100, con hasta 3 decimales.';
    ELSIF (e ->> 'existe')::boolean THEN
      IF e ->> 'mode' = 'POR_UNIDAD' AND v_qty <> trunc(v_qty) THEN
        v_mensaje := 'En un producto por unidad la cantidad debe ser un número entero.';
      ELSIF e ->> 'mode' = 'POR_KILO' AND (v_qty < 0.25 OR v_qty * 4 <> trunc(v_qty * 4)) THEN
        v_mensaje := 'En un producto por kilo la cantidad mínima es 0.25 y sube de 0.25 en 0.25.';
      END IF;
    END IF;
    IF v_mensaje IS NOT NULL THEN
      v_invalidos := v_invalidos || jsonb_build_array(jsonb_build_object(
        'campo', 'items.' || (e ->> 'idx') || '.quantity', 'mensaje', v_mensaje));
    END IF;
    IF NOT (e ->> 'existe')::boolean OR NOT (e ->> 'activo')::boolean OR NOT (e ->> 'visible')::boolean THEN
      v_no_disponibles := v_no_disponibles || jsonb_build_array(jsonb_build_object(
        'productId', e -> 'product_id', 'nombre', e -> 'name'));
    ELSIF (e ->> 'stock')::numeric < v_qty THEN
      v_sin_stock := v_sin_stock || jsonb_build_array(jsonb_build_object(
        'productId', e -> 'product_id', 'nombre', e -> 'name',
        'solicitado', v_qty::numeric(10, 3)::text, 'disponible', (e ->> 'stock')::numeric(10, 3)::text));
    END IF;
  END LOOP;
  IF jsonb_array_length(v_invalidos) > 0 THEN
    RAISE EXCEPTION 'VALIDACION' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('campos', v_invalidos)::text;
  END IF;
  IF jsonb_array_length(v_no_disponibles) > 0 THEN
    RAISE EXCEPTION 'OPERACION_NO_PERMITIDA' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('regla', 'PRODUCTO_NO_DISPONIBLE', 'productos', v_no_disponibles)::text;
  END IF;
  IF jsonb_array_length(v_sin_stock) > 0 THEN
    RAISE EXCEPTION 'STOCK_INSUFICIENTE' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('productos', v_sin_stock)::text;
  END IF;

  -- 6. Escribir. Subtotal = max(1, round(precio × cantidad)) por línea (research R6).
  FOR e IN SELECT * FROM jsonb_array_elements(v_lineas) LOOP
    v_qty := (e ->> 'qty')::numeric;
    v_precio := (e ->> 'price')::int;
    v_sub := greatest(1, round(v_precio * v_qty))::int;
    v_total := v_total + v_sub;
    v_calc := v_calc || jsonb_build_array(e || jsonb_build_object('sub', v_sub));
  END LOOP;

  INSERT INTO orders (customer_id, customer_name, total_cents, idempotency_key, request_hash)
  VALUES (p_cliente_id, v_cliente.name, v_total, p_idempotency_key, v_hash)
  RETURNING id INTO v_pedido_id;

  INSERT INTO sub_orders (order_id, stall_id, stall_code, stall_name, subtotal_cents)
  SELECT v_pedido_id, x.stall_id, vp.code, vp.name, sum(x.sub)::bigint
    FROM jsonb_to_recordset(v_calc) AS x(stall_id uuid, sub int)
    JOIN v_puestos_publicos vp ON vp.stall_id = x.stall_id
   GROUP BY x.stall_id, vp.code, vp.name;
  GET DIAGNOSTICS v_n_sub = ROW_COUNT;

  INSERT INTO order_items (sub_order_id, product_id, product_name, sale_mode, unit_price_cents, quantity, subtotal_cents)
  SELECT so.id, x.product_id, x.name, x.mode, x.price, x.qty, x.sub
    FROM jsonb_to_recordset(v_calc)
         AS x(product_id uuid, stall_id uuid, name text, mode text, price int, qty numeric, sub int)
    JOIN sub_orders so ON so.order_id = v_pedido_id AND so.stall_id = x.stall_id;

  PERFORM auditar_desde_sql(p_cliente_id, 'PEDIDO_CREADO', 'PEDIDO', v_pedido_id::text,
    jsonb_build_object('totalCentimos', v_total, 'subpedidos', v_n_sub, 'lineas', v_n_lineas), p_ctx);

  -- Descuento por producto, en orden de id (las filas ya están bloqueadas).
  FOR e IN SELECT * FROM jsonb_array_elements(v_calc) LOOP
    SELECT id INTO v_sub_id FROM sub_orders
     WHERE order_id = v_pedido_id AND stall_id = (e ->> 'stall_id')::uuid;
    PERFORM inventario_descontar((e ->> 'product_id')::uuid, (e ->> 'qty')::numeric, v_sub_id,
                                 p_cliente_id, 'Pedido creado', p_ctx);
  END LOOP;

  RETURN jsonb_build_object('order_id', v_pedido_id, 'reutilizado', false);
END;
$$;--> statement-breakpoint

-- cambiar_estado_subpedido (research R4). p_accion: ACEPTAR, RECHAZAR, MARCAR_LISTO, ENTREGAR, CANCELAR.
CREATE FUNCTION "public"."cambiar_estado_subpedido"(
  p_subpedido_id uuid, p_actor_id uuid, p_actor_rol text, p_accion text, p_motivo text DEFAULT NULL,
  p_ctx jsonb DEFAULT '{}'::jsonb, p_pedido_id uuid DEFAULT NULL
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_sub record;
  v_nuevo text;
  v_motivo text;
  v_motivo_mov text;
  v_causa text;
  v_accion_audit text;
  v_detalles jsonb;
  v_cancelado boolean;
  it record;
BEGIN
  -- Alcance del actor DENTRO del bloqueo: sin ventana entre comprobar propiedad y bloquear (RB-01).
  IF p_actor_rol = 'CLIENTE' THEN
    SELECT so.* INTO v_sub
      FROM sub_orders so JOIN orders o ON o.id = so.order_id
     WHERE so.id = p_subpedido_id AND o.customer_id = p_actor_id
       AND (p_pedido_id IS NULL OR so.order_id = p_pedido_id)
       FOR UPDATE OF so;
  ELSIF p_actor_rol = 'COMERCIANTE' THEN
    SELECT so.* INTO v_sub
      FROM sub_orders so JOIN stalls s ON s.id = so.stall_id
     WHERE so.id = p_subpedido_id AND s.merchant_id = p_actor_id
       AND (p_pedido_id IS NULL OR so.order_id = p_pedido_id)
       FOR UPDATE OF so;
  ELSE
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  IF v_sub.id IS NULL THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;

  v_nuevo := CASE
    WHEN v_sub.status = 'PENDIENTE' AND p_accion = 'ACEPTAR' AND p_actor_rol = 'COMERCIANTE' THEN 'ACEPTADO'
    WHEN v_sub.status = 'PENDIENTE' AND p_accion = 'RECHAZAR' AND p_actor_rol = 'COMERCIANTE' THEN 'RECHAZADO'
    WHEN v_sub.status = 'PENDIENTE' AND p_accion = 'CANCELAR' AND p_actor_rol = 'CLIENTE' THEN 'CANCELADO'
    WHEN v_sub.status = 'ACEPTADO' AND p_accion = 'MARCAR_LISTO' AND p_actor_rol = 'COMERCIANTE' THEN 'LISTO'
    WHEN v_sub.status = 'LISTO' AND p_accion = 'ENTREGAR' AND p_actor_rol = 'COMERCIANTE' THEN 'ENTREGADO'
  END;
  IF v_nuevo IS NULL THEN
    RAISE EXCEPTION 'TRANSICION_INVALIDA' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('estadoActual', v_sub.status, 'accion', p_accion)::text;
  END IF;

  IF p_accion = 'RECHAZAR' THEN
    v_motivo := btrim(coalesce(p_motivo, ''));
    IF char_length(v_motivo) < 5 OR char_length(v_motivo) > 200 THEN
      RAISE EXCEPTION 'VALIDACION' USING ERRCODE = 'P0001',
        DETAIL = jsonb_build_object('campos', jsonb_build_array(jsonb_build_object(
          'campo', 'reason', 'mensaje', 'El motivo debe tener entre 5 y 200 caracteres.')))::text;
    END IF;
  END IF;

  -- Devolución de stock en la MISMA transacción, bloqueando productos en orden de id.
  IF v_nuevo IN ('CANCELADO', 'RECHAZADO') THEN
    v_causa := v_nuevo;
    v_motivo_mov := CASE WHEN v_nuevo = 'CANCELADO' THEN 'Cancelación del cliente'
                         ELSE 'Rechazado: ' || v_motivo END;
    PERFORM 1 FROM products
     WHERE id IN (SELECT product_id FROM order_items WHERE sub_order_id = v_sub.id)
     ORDER BY id FOR UPDATE;
    FOR it IN SELECT product_id, quantity FROM order_items WHERE sub_order_id = v_sub.id ORDER BY product_id LOOP
      PERFORM inventario_devolver(it.product_id, it.quantity, v_sub.id, p_actor_id, v_motivo_mov, v_causa, p_ctx);
    END LOOP;
  END IF;

  UPDATE sub_orders SET status = v_nuevo, reason = v_motivo, updated_at = now() WHERE id = v_sub.id;
  UPDATE orders SET updated_at = now() WHERE id = v_sub.order_id;

  v_detalles := jsonb_build_object('pedidoId', v_sub.order_id, 'puestoId', v_sub.stall_id);
  v_accion_audit := CASE p_accion
    WHEN 'ACEPTAR' THEN 'SUBPEDIDO_ACEPTADO'
    WHEN 'RECHAZAR' THEN 'SUBPEDIDO_RECHAZADO'
    WHEN 'MARCAR_LISTO' THEN 'SUBPEDIDO_LISTO'
    WHEN 'ENTREGAR' THEN 'SUBPEDIDO_ENTREGADO'
    WHEN 'CANCELAR' THEN 'PEDIDO_CANCELADO'
  END;
  IF p_accion = 'RECHAZAR' THEN
    v_detalles := v_detalles || jsonb_build_object('motivo', v_motivo);
  ELSIF p_accion = 'CANCELAR' THEN
    SELECT NOT EXISTS (SELECT 1 FROM sub_orders WHERE order_id = v_sub.order_id
                          AND status NOT IN ('CANCELADO', 'RECHAZADO')) INTO v_cancelado;
    v_detalles := v_detalles || jsonb_build_object('pedidoCancelado', v_cancelado);
  END IF;
  PERFORM auditar_desde_sql(p_actor_id, v_accion_audit, 'SUBPEDIDO', v_sub.id::text, v_detalles, p_ctx);

  RETURN jsonb_build_object('subpedido_id', v_sub.id, 'estado', v_nuevo, 'pedido_id', v_sub.order_id);
END;
$$;--> statement-breakpoint

-- Privilegios (research R2): solo el propietario (la conexión de servidor de la API) y service_role
-- ejecutan las funciones; anon y authenticated no pueden llamarlas por PostgREST ni ver la vista. El bloque
-- se omite en la BD local de Docker, que no tiene esos roles de Supabase.
REVOKE ALL ON FUNCTION "public"."auditar_desde_sql"(uuid, text, text, text, jsonb, jsonb) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."inventario_descontar"(uuid, numeric, uuid, uuid, text, jsonb) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."inventario_devolver"(uuid, numeric, uuid, uuid, text, text, jsonb) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."crear_pedido"(uuid, uuid, jsonb, jsonb) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."cambiar_estado_subpedido"(uuid, uuid, text, text, text, jsonb, uuid) FROM PUBLIC;--> statement-breakpoint
DO $$
DECLARE
  v_rol text;
BEGIN
  FOREACH v_rol IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_rol) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.auditar_desde_sql(uuid, text, text, text, jsonb, jsonb) FROM %I', v_rol);
      EXECUTE format('REVOKE ALL ON FUNCTION public.inventario_descontar(uuid, numeric, uuid, uuid, text, jsonb) FROM %I', v_rol);
      EXECUTE format('REVOKE ALL ON FUNCTION public.inventario_devolver(uuid, numeric, uuid, uuid, text, text, jsonb) FROM %I', v_rol);
      EXECUTE format('REVOKE ALL ON FUNCTION public.crear_pedido(uuid, uuid, jsonb, jsonb) FROM %I', v_rol);
      EXECUTE format('REVOKE ALL ON FUNCTION public.cambiar_estado_subpedido(uuid, uuid, text, text, text, jsonb, uuid) FROM %I', v_rol);
      EXECUTE format('REVOKE ALL ON public.v_puestos_publicos FROM %I', v_rol);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.crear_pedido(uuid, uuid, jsonb, jsonb) TO service_role;
    GRANT EXECUTE ON FUNCTION public.cambiar_estado_subpedido(uuid, uuid, text, text, text, jsonb, uuid) TO service_role;
  END IF;
END
$$;--> statement-breakpoint
COMMENT ON FUNCTION "public"."crear_pedido"(uuid, uuid, jsonb, jsonb) IS 'RB-03: crea el pedido y descuenta el stock de todos los ítems o de ninguno. Solo la API (spec 005+006).';--> statement-breakpoint
COMMENT ON FUNCTION "public"."cambiar_estado_subpedido"(uuid, uuid, text, text, text, jsonb, uuid) IS 'Transición de estado del subpedido; cancelar o rechazar devuelve el stock en la misma transacción (spec 005+006).';
