-- Spec 011: rediseño de la interfaz web y mejoras de apoyo. Lo generado por drizzle-kit (columnas, índices, CHECK y la
-- ampliación de `audit_log_action_valida` de 70 a 71 acciones con DROP + ADD de la lista completa) va primero; las
-- funciones, el backfill y los CHECK/UNIQUE que dependen del backfill van a mano en este mismo archivo (ADR-006).
-- Las columnas `orders.code`, `categories.slug` se añaden NULL, se rellenan y recién entonces pasan a NOT NULL + UNIQUE.
-- Las funciones de la spec 009 (`crear_pedido`, `cambiar_estado_subpedido`, `recoger_subpedido`, `entregar_pedido`) se
-- reemplazan copiando su cuerpo vigente y añadiendo SOLO las líneas de esta spec (data-model.md). Ninguna regla cambia.
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_valida";--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "sort_order" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "stall_sector_name" text;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "ready_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "picked_up_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "categories_orden_idx" ON "categories" USING btree ("sort_order","name");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_valida" CHECK ("audit_log"."action" in ('REGISTRO', 'LOGIN_OK', 'LOGIN_FALLIDO', 'LOGOUT', 'REFRESH_REUSO_DETECTADO', 'RECUPERACION_SOLICITADA', 'RECUPERACION_USADA', 'CONTRASENA_CAMBIADA', 'USUARIO_CREADO', 'ACTIVACION_ENVIADA', 'ACTIVACION_REENVIADA', 'CUENTA_ACTIVADA', 'USUARIO_CORREGIDO', 'ROL_CAMBIADO', 'CUENTA_SUSPENDIDA', 'CUENTA_REACTIVADA', 'ACCESO_DENEGADO', 'SECTOR_CREADO', 'SECTOR_EDITADO', 'SECTOR_ELIMINADO', 'PUESTO_CREADO', 'PUESTO_EDITADO', 'PUESTO_ESTADO_CAMBIADO', 'COMERCIANTE_ASOCIADO', 'COMERCIANTE_REASIGNADO', 'COMERCIANTE_DESASOCIADO', 'TIENDA_EDITADA', 'TIENDA_ABIERTA', 'TIENDA_CERRADA', 'CATEGORIA_CREADA', 'CATEGORIA_RENOMBRADA', 'CATEGORIA_ACTIVADA', 'CATEGORIA_DESACTIVADA', 'PRODUCTO_CREADO', 'PRODUCTO_ACTUALIZADO', 'PRODUCTO_DESACTIVADO', 'PRODUCTO_ACTIVADO', 'STOCK_AJUSTADO', 'IMAGEN_SUBIDA', 'IMAGEN_QUITADA', 'PEDIDO_CREADO', 'SUBPEDIDO_ACEPTADO', 'SUBPEDIDO_RECHAZADO', 'SUBPEDIDO_LISTO', 'SUBPEDIDO_ENTREGADO', 'PEDIDO_CANCELADO', 'STOCK_DESCONTADO', 'STOCK_DEVUELTO', 'PAGO_PREFERENCIA_CREADA', 'PAGO_PENDIENTE', 'PAGO_APROBADO', 'PAGO_RECHAZADO', 'PAGO_INCIDENCIA', 'PAGO_DUPLICADO', 'PAGO_TARDIO', 'PEDIDO_EXPIRADO', 'PEDIDO_CANCELADO_SIN_PAGO', 'REEMBOLSO_SOLICITADO', 'REEMBOLSO_COMPLETADO', 'REEMBOLSO_FALLIDO', 'REEMBOLSO_REINTENTADO', 'WEBHOOK_FIRMA_INVALIDA', 'PEDIDO_TOMADO', 'PEDIDO_LIBERADO', 'SUBPEDIDO_RECOGIDO', 'LIQUIDACION_REGISTRADA', 'PEDIDO_ENTREGADO', 'PIN_INCORRECTO', 'ENTREGA_BLOQUEADA', 'ENTREGA_DESBLOQUEADA', 'CATEGORIA_EDITADA'));--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_image_url_longitud" CHECK ("categories"."image_url" is null or char_length("categories"."image_url") <= 300);--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_sort_order_rango" CHECK ("categories"."sort_order" between 0 and 9999);--> statement-breakpoint

-- Única fórmula de subtotal por línea (RB: max(1, round(precio × cantidad))), compartida por crear_pedido y cotizar_pedido.
CREATE OR REPLACE FUNCTION "public"."subtotal_linea"(p_precio integer, p_qty numeric) RETURNS integer
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  SET search_path = ''
AS $$ SELECT greatest(1, round(p_precio * p_qty))::int $$;--> statement-breakpoint

-- Código legible del pedido: "AYM-" + 6 símbolos de un alfabeto de 30 (2-9 y A-Z sin I, L, O, U): sin 0/O/1/I/L.
-- 256 mod 30 ≠ 0: se descartan los bytes ≥ 240 para no sesgar la distribución.
CREATE OR REPLACE FUNCTION "public"."generar_codigo_pedido"() RETURNS text
  LANGUAGE plpgsql VOLATILE
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_alfabeto constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_codigo text := '';
  v_byte int;
  v_bytes bytea;
  i int;
BEGIN
  -- Bytes aleatorios sin depender de pgcrypto: `gen_random_uuid()` es del núcleo (CSPRNG). Se omiten los bytes 6 y 8,
  -- que llevan la versión y la variante del UUID (no son aleatorios).
  WHILE char_length(v_codigo) < 6 LOOP
    v_bytes := uuid_send(gen_random_uuid());
    FOR i IN 0..15 LOOP
      CONTINUE WHEN i IN (6, 8);
      v_byte := get_byte(v_bytes, i);
      IF v_byte < 240 AND char_length(v_codigo) < 6 THEN
        v_codigo := v_codigo || substr(v_alfabeto, (v_byte % 30) + 1, 1);
      END IF;
    END LOOP;
  END LOOP;
  RETURN 'AYM-' || v_codigo;
END;
$$;--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Backfill (idempotente por pasos: solo toca filas aún sin dato).
-- ---------------------------------------------------------------------------------------------

-- 1. Categorías: nombre con mayúscula inicial, slug único, imagen sugerida y orden de 10 en 10.
UPDATE "categories" SET "name" = upper(left("name", 1)) || lower(substr("name", 2))
 WHERE "name" <> upper(left("name", 1)) || lower(substr("name", 2))
   AND NOT EXISTS (SELECT 1 FROM "categories" c2
                    WHERE c2.id <> "categories".id
                      AND lower(c2."name") = lower(upper(left("categories"."name", 1)) || lower(substr("categories"."name", 2))));--> statement-breakpoint
WITH base AS (
  SELECT id,
         CASE WHEN char_length(b) < 2 THEN 'cat-' || b ELSE b END AS slug_base,
         row_number() OVER (ORDER BY "name", id) AS orden
    FROM (SELECT id, "name",
                 coalesce(nullif(trim(BOTH '-' FROM regexp_replace(public.normalizar_busqueda("name"), '[^a-z0-9]+', '-', 'g')), ''),
                          'categoria') AS b
            FROM "categories" WHERE "slug" IS NULL) x
), numeradas AS (
  SELECT id, slug_base, orden,
         row_number() OVER (PARTITION BY slug_base ORDER BY orden) AS repeticion
    FROM base
)
UPDATE "categories" c
   SET "slug" = left(n.slug_base, 55) || CASE WHEN n.repeticion > 1 THEN '-' || n.repeticion ELSE '' END,
       "image_url" = '/images/categorias/' || left(n.slug_base, 55) || CASE WHEN n.repeticion > 1 THEN '-' || n.repeticion ELSE '' END || '.jpg',
       "sort_order" = least(n.orden * 10, 9999)
  FROM numeradas n WHERE n.id = c.id;--> statement-breakpoint

-- 2. Pedidos existentes: código único, en orden de creación; reintenta ante un choque.
DO $$
DECLARE
  o record;
  v_codigo text;
BEGIN
  FOR o IN SELECT id FROM "orders" WHERE "code" IS NULL ORDER BY created_at, id LOOP
    LOOP
      v_codigo := public.generar_codigo_pedido();
      EXIT WHEN NOT EXISTS (SELECT 1 FROM "orders" WHERE "code" = v_codigo);
    END LOOP;
    UPDATE "orders" SET "code" = v_codigo WHERE id = o.id;
  END LOOP;
END
$$;--> statement-breakpoint

-- 3. Subpedidos existentes: copia del sector del puesto.
UPDATE "sub_orders" so SET "stall_sector_name" = sec.name
  FROM "stalls" s JOIN "sectors" sec ON sec.id = s.sector_id
 WHERE s.id = so.stall_id AND so."stall_sector_name" IS NULL;--> statement-breakpoint

-- 4. Horas de cada transición reconstruidas desde la auditoría (sin evento → NULL).
UPDATE "sub_orders" so SET "accepted_at" = a.t
  FROM (SELECT entity_id, min(occurred_at) AS t FROM "audit_log"
         WHERE action = 'SUBPEDIDO_ACEPTADO' AND entity_type = 'SUBPEDIDO' AND result = 'OK' GROUP BY entity_id) a
 WHERE a.entity_id = so.id::text AND so."accepted_at" IS NULL;--> statement-breakpoint
UPDATE "sub_orders" so SET "ready_at" = a.t
  FROM (SELECT entity_id, min(occurred_at) AS t FROM "audit_log"
         WHERE action = 'SUBPEDIDO_LISTO' AND entity_type = 'SUBPEDIDO' AND result = 'OK' GROUP BY entity_id) a
 WHERE a.entity_id = so.id::text AND so."ready_at" IS NULL;--> statement-breakpoint
UPDATE "sub_orders" so SET "picked_up_at" = a.t
  FROM (SELECT entity_id, min(occurred_at) AS t FROM "audit_log"
         WHERE action = 'SUBPEDIDO_RECOGIDO' AND entity_type = 'SUBPEDIDO' AND result = 'OK' GROUP BY entity_id) a
 WHERE a.entity_id = so.id::text AND so."picked_up_at" IS NULL;--> statement-breakpoint
UPDATE "sub_orders" so SET "delivered_at" = a.t
  FROM (SELECT entity_id, min(occurred_at) AS t FROM "audit_log"
         WHERE action = 'SUBPEDIDO_ENTREGADO' AND entity_type = 'SUBPEDIDO' AND result = 'OK' GROUP BY entity_id) a
 WHERE a.entity_id = so.id::text AND so."delivered_at" IS NULL;--> statement-breakpoint
UPDATE "sub_orders" so SET "delivered_at" = a.t
  FROM (SELECT entity_id, min(occurred_at) AS t FROM "audit_log"
         WHERE action = 'PEDIDO_ENTREGADO' AND entity_type = 'PEDIDO' AND result = 'OK' GROUP BY entity_id) a
 WHERE a.entity_id = so.order_id::text AND so.status = 'ENTREGADO' AND so."delivered_at" IS NULL;--> statement-breakpoint
-- Un dato incoherente de la auditoría se descarta (se muestra el paso sin hora) en vez de bloquear la migración.
UPDATE "sub_orders" SET "accepted_at" = NULL WHERE "accepted_at" > "ready_at";--> statement-breakpoint
UPDATE "sub_orders" SET "ready_at" = NULL WHERE "ready_at" > "picked_up_at";--> statement-breakpoint
UPDATE "sub_orders" SET "picked_up_at" = NULL WHERE "picked_up_at" > "delivered_at";--> statement-breakpoint

-- 4b. Toda categoría nueva sin slug lo recibe derivado de su nombre (único); la API lo fija explícitamente, esto es la red de seguridad.
CREATE OR REPLACE FUNCTION "public"."categories_asignar_slug"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_base text;
  v_slug text;
  v_n int := 1;
BEGIN
  IF NEW.slug IS NULL THEN
    v_base := coalesce(nullif(trim(BOTH '-' FROM regexp_replace(public.normalizar_busqueda(NEW.name), '[^a-z0-9]+', '-', 'g')), ''),
                       'categoria');
    IF char_length(v_base) < 2 THEN v_base := 'cat-' || v_base; END IF;
    v_base := left(v_base, 55);
    v_slug := v_base;
    WHILE EXISTS (SELECT 1 FROM categories WHERE slug = v_slug) LOOP
      v_n := v_n + 1;
      v_slug := v_base || '-' || v_n;
    END LOOP;
    NEW.slug := v_slug;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "categories_asignar_slug" BEFORE INSERT ON "categories"
  FOR EACH ROW EXECUTE FUNCTION "public"."categories_asignar_slug"();--> statement-breakpoint

-- 5. Con los datos completos: NOT NULL, UNIQUE y los CHECK que dependían del backfill.
ALTER TABLE "categories" ALTER COLUMN "slug" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "code" SET NOT NULL;--> statement-breakpoint
-- Red de seguridad: un pedido insertado sin código (fuera de `crear_pedido`) recibe uno generado.
ALTER TABLE "orders" ALTER COLUMN "code" SET DEFAULT "public"."generar_codigo_pedido"();--> statement-breakpoint
CREATE UNIQUE INDEX "categories_slug_uidx" ON "categories" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_code_uidx" ON "orders" USING btree ("code");--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_slug_formato" CHECK (char_length("categories"."slug") between 2 and 60 and "categories"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_code_formato" CHECK ("orders"."code" ~ '^AYM-[2-9A-HJKMNP-TV-Z]{6}$');--> statement-breakpoint
ALTER TABLE "sub_orders" ADD CONSTRAINT "sub_orders_tiempos_coherentes" CHECK (("sub_orders"."ready_at" is null or "sub_orders"."accepted_at" is null or "sub_orders"."accepted_at" <= "sub_orders"."ready_at") and ("sub_orders"."picked_up_at" is null or "sub_orders"."ready_at" is null or "sub_orders"."ready_at" <= "sub_orders"."picked_up_at") and ("sub_orders"."delivered_at" is null or "sub_orders"."picked_up_at" is null or "sub_orders"."picked_up_at" <= "sub_orders"."delivered_at"));--> statement-breakpoint

-- Funciones de la spec 009 reemplazadas (solo cambian las líneas marcadas con "Spec 011" o las columnas nuevas).
CREATE OR REPLACE FUNCTION "public"."crear_pedido"(
  p_cliente_id uuid, p_idempotency_key uuid, p_items jsonb, p_ctx jsonb DEFAULT '{}'::jsonb,
  p_envio_cents bigint DEFAULT 0, p_expira_min integer DEFAULT 30, p_comision_pct numeric DEFAULT 0,
  p_con_pago boolean DEFAULT false, p_direccion text DEFAULT NULL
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
  v_envio bigint := 0;
  v_codigo text;
  v_intento int;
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

  -- Spec 009: dirección y referencia de entrega (opcional en SQL para los llamadores antiguos; la API la exige).
  IF p_direccion IS NOT NULL AND char_length(btrim(p_direccion)) NOT BETWEEN 5 AND 200 THEN
    RAISE EXCEPTION 'VALIDACION' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('campos', jsonb_build_array(
        jsonb_build_object('campo', 'address', 'mensaje', 'La dirección y referencia debe tener entre 5 y 200 caracteres.')))::text;
  END IF;

  -- 3b. Respaldo sin pg_cron (SC-004): libera el stock retenido por pedidos vencidos antes de reservar.
  IF p_con_pago THEN
    PERFORM expirar_pedidos_no_pagados(200);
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
    v_sub := subtotal_linea(v_precio, v_qty);
    v_total := v_total + v_sub;
    v_calc := v_calc || jsonb_build_array(e || jsonb_build_object('sub', v_sub));
  END LOOP;

  -- Spec 008: con pago, el envío fijo entra en el total y el pedido nace PENDIENTE_PAGO con su hora límite.
  IF p_con_pago THEN
    v_envio := greatest(coalesce(p_envio_cents, 0), 0);
  END IF;
  -- Spec 011: código legible único; ante un choque de código (muy improbable) se reintenta con otro (máx. 5).
  FOR v_intento IN 1..5 LOOP
    v_codigo := generar_codigo_pedido();
    BEGIN
      INSERT INTO orders (code, customer_id, customer_name, delivery_address, total_cents, shipping_cents, payment_status,
                          payment_expires_at, idempotency_key, request_hash)
      VALUES (v_codigo, p_cliente_id, v_cliente.name, nullif(btrim(p_direccion), ''), v_total + v_envio, v_envio,
              CASE WHEN p_con_pago THEN 'PENDIENTE_PAGO' ELSE 'NO_APLICA' END,
              CASE WHEN p_con_pago THEN now() + make_interval(mins => greatest(p_expira_min, 1)) END,
              p_idempotency_key, v_hash)
      RETURNING id INTO v_pedido_id;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- Solo el código se reintenta: cualquier otra violación única (idempotencia) o el último intento se propagan.
      IF v_intento = 5 OR NOT EXISTS (SELECT 1 FROM orders WHERE code = v_codigo) THEN
        RAISE;
      END IF;
    END;
  END LOOP;

  INSERT INTO sub_orders (order_id, stall_id, stall_code, stall_name, stall_sector_name, subtotal_cents,
                          commission_pct, commission_cents)
  SELECT v_pedido_id, g.stall_id, g.code, g.name, g.sector_name, g.subtotal, p_comision_pct,
         round(g.subtotal * p_comision_pct / 100)::bigint
    FROM (SELECT x.stall_id, vp.code, vp.name, vp.sector_name, sum(x.sub)::bigint AS subtotal
            FROM jsonb_to_recordset(v_calc) AS x(stall_id uuid, sub int)
            JOIN v_puestos_publicos vp ON vp.stall_id = x.stall_id
           GROUP BY x.stall_id, vp.code, vp.name, vp.sector_name) g;
  GET DIAGNOSTICS v_n_sub = ROW_COUNT;

  INSERT INTO order_items (sub_order_id, product_id, product_name, sale_mode, unit_price_cents, quantity, subtotal_cents)
  SELECT so.id, x.product_id, x.name, x.mode, x.price, x.qty, x.sub
    FROM jsonb_to_recordset(v_calc)
         AS x(product_id uuid, stall_id uuid, name text, mode text, price int, qty numeric, sub int)
    JOIN sub_orders so ON so.order_id = v_pedido_id AND so.stall_id = x.stall_id;

  PERFORM auditar_desde_sql(p_cliente_id, 'PEDIDO_CREADO', 'PEDIDO', v_pedido_id::text,
    jsonb_build_object('totalCentimos', v_total + v_envio, 'subpedidos', v_n_sub, 'lineas', v_n_lineas,
                       'codigo', v_codigo), p_ctx);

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

CREATE OR REPLACE FUNCTION "public"."cambiar_estado_subpedido"(
  p_subpedido_id uuid, p_actor_id uuid, p_actor_rol text, p_accion text, p_motivo text DEFAULT NULL,
  p_ctx jsonb DEFAULT '{}'::jsonb, p_pedido_id uuid DEFAULT NULL
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_orden uuid;
  v_o record;
  v_sub record;
  v_nuevo text;
  v_motivo text;
  v_motivo_mov text;
  v_causa text;
  v_accion_audit text;
  v_detalles jsonb;
  v_cancelado boolean;
  v_pago record;
  v_reembolsos jsonb := '[]'::jsonb;
  v_reembolso_id uuid;
  it record;
BEGIN
  IF p_actor_rol NOT IN ('CLIENTE', 'COMERCIANTE') THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;

  -- 1. Alcance del actor (RB-01): sin bloquear todavía, para poder bloquear el pedido ANTES que el subpedido.
  IF p_actor_rol = 'CLIENTE' THEN
    SELECT so.order_id INTO v_orden
      FROM sub_orders so JOIN orders o ON o.id = so.order_id
     WHERE so.id = p_subpedido_id AND o.customer_id = p_actor_id
       AND (p_pedido_id IS NULL OR so.order_id = p_pedido_id);
  ELSE
    SELECT so.order_id INTO v_orden
      FROM sub_orders so JOIN stalls s ON s.id = so.stall_id
     WHERE so.id = p_subpedido_id AND s.merchant_id = p_actor_id
       AND (p_pedido_id IS NULL OR so.order_id = p_pedido_id);
  END IF;
  IF v_orden IS NULL THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;

  -- 2. Orden de bloqueo: pedido → subpedido → productos.
  SELECT * INTO v_o FROM orders WHERE id = v_orden FOR UPDATE;
  -- Un pedido nunca pagado (PENDIENTE_PAGO, RECHAZADO_PAGO, EXPIRADO, o REEMBOLSADO sin pago aplicado) no existe
  -- para el comerciante; un pedido pagado y luego reembolsado conserva su historial (paid_at) pero es de solo lectura.
  IF p_actor_rol = 'COMERCIANTE'
     AND NOT (v_o.payment_status IN ('PAGADO', 'REEMBOLSADO_PARCIAL', 'NO_APLICA')
              OR (v_o.payment_status = 'REEMBOLSADO' AND v_o.paid_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  SELECT * INTO v_sub FROM sub_orders WHERE id = p_subpedido_id FOR UPDATE;

  -- Cliente sobre un pedido sin pagar: se cancela el pedido entero, no un subpedido.
  IF p_actor_rol = 'CLIENTE' AND p_accion = 'CANCELAR' AND v_sub.status = 'PENDIENTE'
     AND v_o.payment_status IN ('PENDIENTE_PAGO', 'RECHAZADO_PAGO') THEN
    RAISE EXCEPTION 'OPERACION_NO_PERMITIDA' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('regla', 'PEDIDO_SIN_PAGAR')::text;
  END IF;

  v_nuevo := CASE
    WHEN v_sub.status = 'PENDIENTE' AND p_accion = 'ACEPTAR' AND p_actor_rol = 'COMERCIANTE' THEN 'ACEPTADO'
    WHEN v_sub.status IN ('PENDIENTE', 'ACEPTADO') AND p_accion = 'RECHAZAR' AND p_actor_rol = 'COMERCIANTE' THEN 'RECHAZADO'
    WHEN v_sub.status = 'PENDIENTE' AND p_accion = 'CANCELAR' AND p_actor_rol = 'CLIENTE' THEN 'CANCELADO'
    WHEN v_sub.status IN ('PENDIENTE', 'ACEPTADO') AND p_accion = 'MARCAR_LISTO' AND p_actor_rol = 'COMERCIANTE' THEN 'LISTO'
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

  UPDATE sub_orders SET status = v_nuevo, reason = v_motivo, updated_at = now(),
         accepted_at = CASE WHEN v_nuevo = 'ACEPTADO' THEN now() ELSE accepted_at END,
         ready_at = CASE WHEN v_nuevo = 'LISTO' THEN now() ELSE ready_at END
   WHERE id = v_sub.id;
  UPDATE orders SET updated_at = now() WHERE id = v_sub.order_id;

  v_detalles := jsonb_build_object('pedidoId', v_sub.order_id, 'puestoId', v_sub.stall_id);
  v_accion_audit := CASE p_accion
    WHEN 'ACEPTAR' THEN 'SUBPEDIDO_ACEPTADO'
    WHEN 'RECHAZAR' THEN 'SUBPEDIDO_RECHAZADO'
    WHEN 'MARCAR_LISTO' THEN 'SUBPEDIDO_LISTO'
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

  -- Reembolso (spec 008): solo si el pedido ya se cobró.
  IF v_nuevo IN ('CANCELADO', 'RECHAZADO') AND v_o.payment_status IN ('PAGADO', 'REEMBOLSADO_PARCIAL') THEN
    SELECT id INTO v_pago FROM payments WHERE order_id = v_sub.order_id AND outcome = 'APLICADO';
    IF v_pago.id IS NOT NULL THEN
      v_reembolso_id := crear_reembolso(v_sub.order_id, v_sub.id, v_pago.id, 'SUBPEDIDO', v_sub.subtotal_cents,
                                        p_actor_id, p_ctx);
      v_reembolsos := v_reembolsos || to_jsonb(v_reembolso_id);
      IF NOT EXISTS (SELECT 1 FROM sub_orders WHERE order_id = v_sub.order_id
                        AND status NOT IN ('CANCELADO', 'RECHAZADO')) AND v_o.shipping_cents > 0 THEN
        v_reembolso_id := crear_reembolso(v_sub.order_id, NULL, v_pago.id, 'ENVIO', v_o.shipping_cents,
                                          p_actor_id, p_ctx);
        v_reembolsos := v_reembolsos || to_jsonb(v_reembolso_id);
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('subpedido_id', v_sub.id, 'estado', v_nuevo, 'pedido_id', v_sub.order_id,
                            'reembolsos', v_reembolsos);
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."recoger_subpedido"(
  p_subpedido_id uuid, p_repartidor_id uuid, p_pedido_id uuid DEFAULT NULL, p_ctx jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_orden uuid;
  v_o record;
  v_sub record;
  v_liq uuid;
BEGIN
  SELECT so.order_id INTO v_orden
    FROM sub_orders so JOIN orders o ON o.id = so.order_id
   WHERE so.id = p_subpedido_id AND o.courier_id = p_repartidor_id
     AND (p_pedido_id IS NULL OR so.order_id = p_pedido_id);
  IF v_orden IS NULL THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;

  SELECT * INTO v_o FROM orders WHERE id = v_orden FOR UPDATE;
  IF v_o.courier_id IS DISTINCT FROM p_repartidor_id THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  SELECT * INTO v_sub FROM sub_orders WHERE id = p_subpedido_id FOR UPDATE;
  IF v_sub.status <> 'LISTO' THEN
    RAISE EXCEPTION 'TRANSICION_INVALIDA' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('estadoActual', v_sub.status, 'accion', 'RECOGER')::text;
  END IF;

  UPDATE sub_orders SET status = 'RECOGIDO', picked_up_at = now(), updated_at = now() WHERE id = v_sub.id;
  UPDATE orders SET updated_at = now() WHERE id = v_o.id;
  INSERT INTO settlements (sub_order_id, order_id, stall_id, stall_code, stall_name, courier_id, amount_cents)
  VALUES (v_sub.id, v_sub.order_id, v_sub.stall_id, v_sub.stall_code, v_sub.stall_name, p_repartidor_id,
          v_sub.settlement_cents)
  RETURNING id INTO v_liq;

  PERFORM auditar_desde_sql(p_repartidor_id, 'SUBPEDIDO_RECOGIDO', 'SUBPEDIDO', v_sub.id::text,
    jsonb_build_object('pedidoId', v_sub.order_id, 'puestoId', v_sub.stall_id, 'repartidorId', p_repartidor_id), p_ctx);
  PERFORM auditar_desde_sql(p_repartidor_id, 'LIQUIDACION_REGISTRADA', 'LIQUIDACION', v_liq::text,
    jsonb_build_object('pedidoId', v_sub.order_id, 'puestoId', v_sub.stall_id, 'repartidorId', p_repartidor_id,
                       'montoCents', v_sub.settlement_cents), p_ctx);
  RETURN jsonb_build_object('subpedido_id', v_sub.id, 'pedido_id', v_sub.order_id, 'estado', 'RECOGIDO',
                            'monto_cents', v_sub.settlement_cents);
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."entregar_pedido"(
  p_pedido_id uuid, p_repartidor_id uuid, p_pin text, p_max_intentos integer DEFAULT 5,
  p_ctx jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_o record;
  v_pendientes integer;
  v_recogidos integer;
  v_intentos integer;
BEGIN
  PERFORM 1 FROM orders WHERE id = p_pedido_id AND courier_id = p_repartidor_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  SELECT * INTO v_o FROM orders WHERE id = p_pedido_id FOR UPDATE;
  IF v_o.courier_id IS DISTINCT FROM p_repartidor_id THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  IF v_o.delivered_at IS NOT NULL THEN
    RETURN jsonb_build_object('resultado', 'ENTREGADO', 'reutilizado', true);
  END IF;
  IF v_o.pin_locked_at IS NOT NULL THEN
    RETURN jsonb_build_object('resultado', 'BLOQUEADO', 'intentos_restantes', 0);
  END IF;

  PERFORM 1 FROM sub_orders WHERE order_id = p_pedido_id ORDER BY id FOR UPDATE;
  SELECT count(*) FILTER (WHERE status IN ('PENDIENTE', 'ACEPTADO', 'LISTO')),
         count(*) FILTER (WHERE status = 'RECOGIDO')
    INTO v_pendientes, v_recogidos
    FROM sub_orders WHERE order_id = p_pedido_id;
  IF v_pendientes > 0 OR v_recogidos = 0 THEN
    RAISE EXCEPTION 'ENTREGA_NO_LISTA' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('pendientes', v_pendientes)::text;
  END IF;

  IF v_o.delivery_pin IS NULL OR p_pin IS DISTINCT FROM v_o.delivery_pin THEN
    v_intentos := v_o.pin_attempts + 1;
    UPDATE orders
       SET pin_attempts = v_intentos,
           pin_locked_at = CASE WHEN v_intentos >= p_max_intentos THEN now() END,
           updated_at = now()
     WHERE id = v_o.id;
    PERFORM auditar_desde_sql(p_repartidor_id, 'PIN_INCORRECTO', 'PEDIDO', v_o.id::text,
      jsonb_build_object('pedidoId', v_o.id, 'intentos', v_intentos), p_ctx);
    IF v_intentos >= p_max_intentos THEN
      PERFORM auditar_desde_sql(p_repartidor_id, 'ENTREGA_BLOQUEADA', 'PEDIDO', v_o.id::text,
        jsonb_build_object('pedidoId', v_o.id, 'intentos', v_intentos), p_ctx);
      RETURN jsonb_build_object('resultado', 'BLOQUEADO', 'intentos_restantes', 0);
    END IF;
    RETURN jsonb_build_object('resultado', 'PIN_INCORRECTO', 'intentos_restantes', p_max_intentos - v_intentos);
  END IF;

  UPDATE sub_orders SET status = 'ENTREGADO', delivered_at = now(), updated_at = now()
   WHERE order_id = p_pedido_id AND status = 'RECOGIDO';
  UPDATE orders SET delivered_at = now(), pin_attempts = 0, updated_at = now() WHERE id = v_o.id;
  PERFORM auditar_desde_sql(p_repartidor_id, 'SUBPEDIDO_ENTREGADO', 'SUBPEDIDO', s.id::text,
           jsonb_build_object('pedidoId', v_o.id, 'puestoId', s.stall_id), p_ctx)
     FROM sub_orders s WHERE s.order_id = p_pedido_id AND s.status = 'ENTREGADO';
  PERFORM auditar_desde_sql(p_repartidor_id, 'PEDIDO_ENTREGADO', 'PEDIDO', v_o.id::text,
    jsonb_build_object('pedidoId', v_o.id, 'repartidorId', p_repartidor_id, 'subpedidos', v_recogidos), p_ctx);
  RETURN jsonb_build_object('resultado', 'ENTREGADO', 'reutilizado', false);
END;
$$;--> statement-breakpoint

-- Cotización (spec 011, B5): MISMAS validaciones, errores y fórmula que `crear_pedido`, pero de solo lectura: no bloquea
-- filas, no reserva stock, no escribe pedidos ni auditoría. Devuelve el total que `crear_pedido` guardaría con los mismos
-- ítems y el mismo envío. STABLE: PostgreSQL impide que escriba.
CREATE OR REPLACE FUNCTION "public"."cotizar_pedido"(p_items jsonb, p_envio_cents bigint DEFAULT 0) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_agrupadas jsonb;
  v_lineas jsonb;
  v_calc jsonb := '[]'::jsonb;
  v_invalidos jsonb := '[]'::jsonb;
  v_no_disponibles jsonb := '[]'::jsonb;
  v_sin_stock jsonb := '[]'::jsonb;
  e jsonb;
  v_qty numeric;
  v_sub int;
  v_total bigint := 0;
  v_mensaje text;
  v_n_lineas int;
  v_envio bigint;
  v_puestos jsonb;
BEGIN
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

  FOR e IN SELECT * FROM jsonb_array_elements(v_lineas) LOOP
    v_sub := subtotal_linea((e ->> 'price')::int, (e ->> 'qty')::numeric);
    v_total := v_total + v_sub;
    v_calc := v_calc || jsonb_build_array(e || jsonb_build_object('sub', v_sub));
  END LOOP;
  v_envio := greatest(coalesce(p_envio_cents, 0), 0);

  SELECT jsonb_agg(jsonb_build_object(
           'stall', jsonb_build_object('stallId', g.stall_id, 'code', g.code, 'name', g.name,
                                       'sectorName', g.sector_name),
           'itemCount', g.n, 'subtotalCents', g.subtotal) ORDER BY g.code)
    INTO v_puestos
    FROM (SELECT x.stall_id, vp.code, vp.name, vp.sector_name, count(*)::int AS n, sum(x.sub)::bigint AS subtotal
            FROM jsonb_to_recordset(v_calc) AS x(stall_id uuid, sub int)
            JOIN v_puestos_publicos vp ON vp.stall_id = x.stall_id
           GROUP BY x.stall_id, vp.code, vp.name, vp.sector_name) g;

  RETURN jsonb_build_object('puestos', v_puestos, 'itemCount', v_n_lineas, 'subtotalCents', v_total,
                            'shippingCents', v_envio, 'totalCents', v_total + v_envio);
END;
$$;--> statement-breakpoint

-- Privilegios (patrón de la 005/008/009): las funciones nuevas no son ejecutables por PUBLIC, anon ni authenticated;
-- solo el propietario (conexión de servidor de la API) y service_role. `CREATE OR REPLACE` conserva los de las demás.
DO $$
DECLARE
  f record;
  v_rol text;
  v_nombres text[] := ARRAY['cotizar_pedido', 'generar_codigo_pedido', 'subtotal_linea'];
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS firma
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = ANY (v_nombres) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.firma);
    FOREACH v_rol IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_rol) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f.firma, v_rol);
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.firma);
    END IF;
  END LOOP;
END
$$;
