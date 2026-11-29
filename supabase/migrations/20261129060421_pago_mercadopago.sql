-- Spec 008: pago único del pedido con Mercado Pago Checkout Pro, tarifa de envío, expiración de pedidos no pagados
-- y reembolsos. Las tablas, columnas y CHECK (incluida la ampliación de `audit_log_action_valida` a 62 acciones, con
-- DROP + ADD de la lista completa) las genera drizzle-kit; las funciones y los privilegios van a mano en este mismo
-- archivo (ADR-006). Migración ADITIVA salvo: `crear_pedido` cambia de firma (se reemplaza),
-- `cambiar_estado_subpedido` se reemplaza con la misma firma y `sub_orders_reason_solo_rechazo` se sustituye por
-- `sub_orders_reason_por_estado` (un CANCELADO puede llevar motivo: "Pago no realizado").
-- Los pedidos existentes quedan NO_APLICA, sin envío y sin comisión; `settlement_cents` es una columna generada
-- (subtotal − comisión), así que los subpedidos existentes quedan con liquidación = subtotal.
-- El job de pg_cron va en otra migración condicionada (`..._pago_cron.sql`).
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"mp_payment_id" text NOT NULL,
	"status" text NOT NULL,
	"status_detail" text,
	"amount_cents" bigint NOT NULL,
	"currency" text NOT NULL,
	"approved_at" timestamp with time zone,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_status_valido" CHECK ("payments"."status" in ('approved', 'rejected', 'pending', 'in_process', 'authorized', 'cancelled', 'refunded', 'charged_back', 'in_mediation', 'desconocido')),
	CONSTRAINT "payments_outcome_valido" CHECK ("payments"."outcome" in ('APLICADO', 'REGISTRADO', 'DUPLICADO', 'TARDIO', 'INCIDENCIA')),
	CONSTRAINT "payments_amount_no_negativo" CHECK ("payments"."amount_cents" >= 0),
	CONSTRAINT "payments_status_detail_longitud" CHECK (char_length("payments"."status_detail") <= 100)
);
--> statement-breakpoint
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"sub_order_id" uuid,
	"payment_id" uuid NOT NULL,
	"type" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"status" text DEFAULT 'SOLICITADO' NOT NULL,
	"idempotency_key" uuid DEFAULT gen_random_uuid() NOT NULL,
	"mp_refund_id" text,
	"error_code" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"requested_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "refunds_type_valido" CHECK ("refunds"."type" in ('SUBPEDIDO', 'ENVIO', 'TOTAL', 'DUPLICADO')),
	CONSTRAINT "refunds_status_valido" CHECK ("refunds"."status" in ('SOLICITADO', 'COMPLETADO', 'FALLIDO')),
	CONSTRAINT "refunds_amount_positivo" CHECK ("refunds"."amount_cents" > 0),
	CONSTRAINT "refunds_subpedido_coherente" CHECK (("refunds"."type" = 'SUBPEDIDO') = ("refunds"."sub_order_id" is not null)),
	CONSTRAINT "refunds_completado_con_id" CHECK ("refunds"."status" <> 'COMPLETADO' or ("refunds"."mp_refund_id" is not null and "refunds"."completed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "refunds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" text NOT NULL,
	"mp_payment_id" text,
	"topic" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"result" text,
	CONSTRAINT "webhook_events_result_valido" CHECK ("webhook_events"."result" is null or "webhook_events"."result" in ('APLICADO', 'NO_OP', 'INCIDENCIA', 'IGNORADO'))
);
--> statement-breakpoint
ALTER TABLE "webhook_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_valida";--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_payment_status_valido";--> statement-breakpoint
ALTER TABLE "sub_orders" DROP CONSTRAINT "sub_orders_reason_solo_rechazo";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "courier_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "mp_preference_id" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "mp_init_point" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "mp_sandbox_init_point" text;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "commission_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "commission_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sub_orders" ADD COLUMN "settlement_cents" bigint GENERATED ALWAYS AS (subtotal_cents - commission_cents) STORED NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_sub_order_id_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."sub_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_mp_payment_uidx" ON "payments" USING btree ("mp_payment_id");--> statement-breakpoint
CREATE INDEX "payments_order_idx" ON "payments" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_un_aplicado_uidx" ON "payments" USING btree ("order_id") WHERE "payments"."outcome" = 'APLICADO';--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_idempotency_uidx" ON "refunds" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_subpedido_uidx" ON "refunds" USING btree ("sub_order_id") WHERE "refunds"."type" = 'SUBPEDIDO';--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_envio_uidx" ON "refunds" USING btree ("order_id") WHERE "refunds"."type" = 'ENVIO';--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_total_uidx" ON "refunds" USING btree ("order_id") WHERE "refunds"."type" = 'TOTAL';--> statement-breakpoint
CREATE INDEX "refunds_estado_idx" ON "refunds" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "refunds_order_idx" ON "refunds" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_events_request_uidx" ON "webhook_events" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "webhook_events_received_idx" ON "webhook_events" USING btree ("received_at");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_courier_id_users_id_fk" FOREIGN KEY ("courier_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_por_expirar_idx" ON "orders" USING btree ("payment_expires_at") WHERE "orders"."payment_status" in ('PENDIENTE_PAGO', 'RECHAZADO_PAGO');--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_valida" CHECK ("audit_log"."action" in ('REGISTRO', 'LOGIN_OK', 'LOGIN_FALLIDO', 'LOGOUT', 'REFRESH_REUSO_DETECTADO', 'RECUPERACION_SOLICITADA', 'RECUPERACION_USADA', 'CONTRASENA_CAMBIADA', 'USUARIO_CREADO', 'ACTIVACION_ENVIADA', 'ACTIVACION_REENVIADA', 'CUENTA_ACTIVADA', 'USUARIO_CORREGIDO', 'ROL_CAMBIADO', 'CUENTA_SUSPENDIDA', 'CUENTA_REACTIVADA', 'ACCESO_DENEGADO', 'SECTOR_CREADO', 'SECTOR_EDITADO', 'SECTOR_ELIMINADO', 'PUESTO_CREADO', 'PUESTO_EDITADO', 'PUESTO_ESTADO_CAMBIADO', 'COMERCIANTE_ASOCIADO', 'COMERCIANTE_REASIGNADO', 'COMERCIANTE_DESASOCIADO', 'TIENDA_EDITADA', 'TIENDA_ABIERTA', 'TIENDA_CERRADA', 'CATEGORIA_CREADA', 'CATEGORIA_RENOMBRADA', 'CATEGORIA_ACTIVADA', 'CATEGORIA_DESACTIVADA', 'PRODUCTO_CREADO', 'PRODUCTO_ACTUALIZADO', 'PRODUCTO_DESACTIVADO', 'PRODUCTO_ACTIVADO', 'STOCK_AJUSTADO', 'IMAGEN_SUBIDA', 'IMAGEN_QUITADA', 'PEDIDO_CREADO', 'SUBPEDIDO_ACEPTADO', 'SUBPEDIDO_RECHAZADO', 'SUBPEDIDO_LISTO', 'SUBPEDIDO_ENTREGADO', 'PEDIDO_CANCELADO', 'STOCK_DESCONTADO', 'STOCK_DEVUELTO', 'PAGO_PREFERENCIA_CREADA', 'PAGO_PENDIENTE', 'PAGO_APROBADO', 'PAGO_RECHAZADO', 'PAGO_INCIDENCIA', 'PAGO_DUPLICADO', 'PAGO_TARDIO', 'PEDIDO_EXPIRADO', 'PEDIDO_CANCELADO_SIN_PAGO', 'REEMBOLSO_SOLICITADO', 'REEMBOLSO_COMPLETADO', 'REEMBOLSO_FALLIDO', 'REEMBOLSO_REINTENTADO', 'WEBHOOK_FIRMA_INVALIDA'));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shipping_no_negativo" CHECK ("orders"."shipping_cents" >= 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_expiracion_coherente" CHECK ("orders"."payment_status" = 'NO_APLICA' or "orders"."payment_expires_at" is not null);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_payment_status_valido" CHECK ("orders"."payment_status" in ('NO_APLICA', 'PENDIENTE_PAGO', 'PAGADO', 'RECHAZADO_PAGO', 'EXPIRADO', 'REEMBOLSADO_PARCIAL', 'REEMBOLSADO'));--> statement-breakpoint
ALTER TABLE "sub_orders" ADD CONSTRAINT "sub_orders_reason_por_estado" CHECK (("sub_orders"."status" <> 'RECHAZADO' or "sub_orders"."reason" is not null) and ("sub_orders"."status" in ('RECHAZADO', 'CANCELADO') or "sub_orders"."reason" is null));--> statement-breakpoint
ALTER TABLE "sub_orders" ADD CONSTRAINT "sub_orders_commission_pct_valido" CHECK ("sub_orders"."commission_pct" between 0 and 100);--> statement-breakpoint
ALTER TABLE "sub_orders" ADD CONSTRAINT "sub_orders_commission_valida" CHECK ("sub_orders"."commission_cents" >= 0 and "sub_orders"."commission_cents" <= "sub_orders"."subtotal_cents");

-- crear_pedido v2: cambia de firma (más parámetros), por eso se elimina la de la 005 y se crea la nueva.
DROP FUNCTION "public"."crear_pedido"(uuid, uuid, jsonb, jsonb);--> statement-breakpoint
CREATE FUNCTION "public"."crear_pedido"(
  p_cliente_id uuid, p_idempotency_key uuid, p_items jsonb, p_ctx jsonb DEFAULT '{}'::jsonb,
  p_envio_cents bigint DEFAULT 0, p_expira_min integer DEFAULT 30, p_comision_pct numeric DEFAULT 0,
  p_con_pago boolean DEFAULT false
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
    v_sub := greatest(1, round(v_precio * v_qty))::int;
    v_total := v_total + v_sub;
    v_calc := v_calc || jsonb_build_array(e || jsonb_build_object('sub', v_sub));
  END LOOP;

  -- Spec 008: con pago, el envío fijo entra en el total y el pedido nace PENDIENTE_PAGO con su hora límite.
  IF p_con_pago THEN
    v_envio := greatest(coalesce(p_envio_cents, 0), 0);
  END IF;
  INSERT INTO orders (customer_id, customer_name, total_cents, shipping_cents, payment_status,
                      payment_expires_at, idempotency_key, request_hash)
  VALUES (p_cliente_id, v_cliente.name, v_total + v_envio, v_envio,
          CASE WHEN p_con_pago THEN 'PENDIENTE_PAGO' ELSE 'NO_APLICA' END,
          CASE WHEN p_con_pago THEN now() + make_interval(mins => greatest(p_expira_min, 1)) END,
          p_idempotency_key, v_hash)
  RETURNING id INTO v_pedido_id;

  INSERT INTO sub_orders (order_id, stall_id, stall_code, stall_name, subtotal_cents,
                          commission_pct, commission_cents)
  SELECT v_pedido_id, g.stall_id, g.code, g.name, g.subtotal, p_comision_pct,
         round(g.subtotal * p_comision_pct / 100)::bigint
    FROM (SELECT x.stall_id, vp.code, vp.name, sum(x.sub)::bigint AS subtotal
            FROM jsonb_to_recordset(v_calc) AS x(stall_id uuid, sub int)
            JOIN v_puestos_publicos vp ON vp.stall_id = x.stall_id
           GROUP BY x.stall_id, vp.code, vp.name) g;
  GET DIAGNOSTICS v_n_sub = ROW_COUNT;

  INSERT INTO order_items (sub_order_id, product_id, product_name, sale_mode, unit_price_cents, quantity, subtotal_cents)
  SELECT so.id, x.product_id, x.name, x.mode, x.price, x.qty, x.sub
    FROM jsonb_to_recordset(v_calc)
         AS x(product_id uuid, stall_id uuid, name text, mode text, price int, qty numeric, sub int)
    JOIN sub_orders so ON so.order_id = v_pedido_id AND so.stall_id = x.stall_id;

  PERFORM auditar_desde_sql(p_cliente_id, 'PEDIDO_CREADO', 'PEDIDO', v_pedido_id::text,
    jsonb_build_object('totalCentimos', v_total + v_envio, 'subpedidos', v_n_sub, 'lineas', v_n_lineas), p_ctx);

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

-- ---------------------------------------------------------------------------------------------
-- Spec 008: pago único con Mercado Pago, expiración y reembolsos. Mismo patrón que la 005: funciones
-- SECURITY DEFINER con search_path fijo, bloqueo FOR UPDATE de la fila del pedido y errores de negocio
-- como excepciones P0001 (mensaje = código, DETAIL = JSON). Los flujos que deben CONFIRMAR su efecto y
-- además informar de un caso de negocio (p. ej. un pedido que acaba de vencer) devuelven un jsonb con
-- `resultado` en lugar de lanzar, para que PostgreSQL no revierta lo hecho.
--
-- Orden de bloqueo (evita interbloqueos): orders → sub_orders → products (por id) → refunds.
-- ---------------------------------------------------------------------------------------------

-- Expira UN pedido sin pagar: subpedidos PENDIENTE → CANCELADO con motivo, stock devuelto, pedido EXPIRADO.
-- p_via: BARRIDO | PEREZOSA (auditoría PEDIDO_EXPIRADO) o CLIENTE (auditoría PEDIDO_CANCELADO_SIN_PAGO).
-- Devuelve cuántos subpedidos canceló (0 = el pedido no estaba en un estado pagable). Interna.
CREATE FUNCTION "public"."expirar_pedido"(
  p_pedido_id uuid, p_motivo text, p_via text, p_actor_id uuid, p_ctx jsonb
) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_o record;
  so record;
  it record;
  v_n integer := 0;
BEGIN
  SELECT id, payment_status INTO v_o FROM orders WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND OR v_o.payment_status NOT IN ('PENDIENTE_PAGO', 'RECHAZADO_PAGO') THEN
    RETURN 0;
  END IF;

  PERFORM 1 FROM products
   WHERE id IN (SELECT oi.product_id FROM order_items oi
                  JOIN sub_orders s ON s.id = oi.sub_order_id WHERE s.order_id = p_pedido_id)
   ORDER BY id FOR UPDATE;

  FOR so IN SELECT id FROM sub_orders WHERE order_id = p_pedido_id AND status = 'PENDIENTE' ORDER BY id LOOP
    FOR it IN SELECT product_id, quantity FROM order_items WHERE sub_order_id = so.id ORDER BY product_id LOOP
      PERFORM inventario_devolver(it.product_id, it.quantity, so.id, p_actor_id,
                                  'Pedido sin pagar: ' || p_motivo, 'CANCELADO', p_ctx);
    END LOOP;
    UPDATE sub_orders SET status = 'CANCELADO', reason = p_motivo, updated_at = now() WHERE id = so.id;
    v_n := v_n + 1;
  END LOOP;

  UPDATE orders SET payment_status = 'EXPIRADO', updated_at = now() WHERE id = p_pedido_id;

  IF p_via = 'CLIENTE' THEN
    PERFORM auditar_desde_sql(p_actor_id, 'PEDIDO_CANCELADO_SIN_PAGO', 'PEDIDO', p_pedido_id::text,
      jsonb_build_object('pedidoId', p_pedido_id, 'subpedidos', v_n), p_ctx);
  ELSE
    PERFORM auditar_desde_sql(p_actor_id, 'PEDIDO_EXPIRADO', 'PEDIDO', p_pedido_id::text,
      jsonb_build_object('pedidoId', p_pedido_id, 'via', p_via, 'subpedidos', v_n), p_ctx);
  END IF;
  RETURN v_n;
END;
$$;--> statement-breakpoint

-- Barrido: expira los pedidos no pagados cuya hora límite pasó (pg_cron cada 5 min y respaldo de crear_pedido).
-- SKIP LOCKED: no espera a quien esté pagando o expirando ese pedido. Devuelve cuántos pedidos expiró.
CREATE FUNCTION "public"."expirar_pedidos_no_pagados"(p_limite integer DEFAULT 200) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
  v_total integer := 0;
BEGIN
  FOR r IN
    SELECT id FROM orders
     WHERE payment_status IN ('PENDIENTE_PAGO', 'RECHAZADO_PAGO') AND payment_expires_at < now()
     ORDER BY payment_expires_at
     LIMIT greatest(p_limite, 1)
       FOR UPDATE SKIP LOCKED
  LOOP
    IF expirar_pedido(r.id, 'Pago no realizado', 'BARRIDO', NULL, '{}'::jsonb) > 0 THEN
      v_total := v_total + 1;
    END IF;
  END LOOP;
  RETURN v_total;
END;
$$;--> statement-breakpoint

-- Verificación perezosa de UN pedido: lo expira si ya venció. Devuelve true si lo expiró.
CREATE FUNCTION "public"."expirar_si_vencido"(p_pedido_id uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_o record;
BEGIN
  SELECT payment_status, payment_expires_at INTO v_o FROM orders WHERE id = p_pedido_id FOR UPDATE SKIP LOCKED;
  IF NOT FOUND OR v_o.payment_status NOT IN ('PENDIENTE_PAGO', 'RECHAZADO_PAGO')
     OR v_o.payment_expires_at >= now() THEN
    RETURN false;
  END IF;
  RETURN expirar_pedido(p_pedido_id, 'Pago no realizado', 'PEREZOSA', NULL, '{}'::jsonb) > 0;
END;
$$;--> statement-breakpoint

-- Datos para pagar un pedido del cliente. `resultado`: OK | EXPIRADO | NO_PAGABLE. Un pedido vencido se expira
-- aquí mismo (y por eso se informa en vez de lanzar: la expiración debe confirmarse).
CREATE FUNCTION "public"."preparar_pago"(p_pedido_id uuid, p_cliente_id uuid, p_ctx jsonb DEFAULT '{}'::jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_o record;
BEGIN
  SELECT * INTO v_o FROM orders WHERE id = p_pedido_id AND customer_id = p_cliente_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  IF v_o.payment_status IN ('PENDIENTE_PAGO', 'RECHAZADO_PAGO') AND v_o.payment_expires_at < now() THEN
    PERFORM expirar_pedido(p_pedido_id, 'Pago no realizado', 'PEREZOSA', NULL, p_ctx);
    SELECT * INTO v_o FROM orders WHERE id = p_pedido_id;
  END IF;
  IF v_o.payment_status = 'EXPIRADO' THEN
    RETURN jsonb_build_object('resultado', 'EXPIRADO', 'estado_pago', v_o.payment_status);
  END IF;
  IF v_o.payment_status NOT IN ('PENDIENTE_PAGO', 'RECHAZADO_PAGO') THEN
    RETURN jsonb_build_object('resultado', 'NO_PAGABLE', 'estado_pago', v_o.payment_status);
  END IF;
  RETURN jsonb_build_object(
    'resultado', 'OK',
    'estado_pago', v_o.payment_status,
    'pedido_id', v_o.id,
    'total_cents', v_o.total_cents,
    'shipping_cents', v_o.shipping_cents,
    'expira_en', v_o.payment_expires_at,
    'preferencia', CASE WHEN v_o.mp_preference_id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_o.mp_preference_id, 'init_point', v_o.mp_init_point, 'sandbox_init_point', v_o.mp_sandbox_init_point) END,
    'subpedidos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', so.id, 'codigo', so.stall_code, 'subtotal_cents', so.subtotal_cents,
               'productos', (SELECT count(*) FROM order_items oi WHERE oi.sub_order_id = so.id)) ORDER BY so.stall_code), '[]'::jsonb)
        FROM sub_orders so WHERE so.order_id = v_o.id));
END;
$$;--> statement-breakpoint

-- Guarda la preferencia solo si el pedido aún no tiene una (la primera gana). Devuelve la que quedó guardada.
CREATE FUNCTION "public"."registrar_preferencia"(
  p_pedido_id uuid, p_pref_id text, p_init_point text, p_sandbox_init_point text, p_ctx jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_o record;
  v_reutilizada boolean := true;
BEGIN
  SELECT * INTO v_o FROM orders WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  IF v_o.mp_preference_id IS NULL THEN
    UPDATE orders
       SET mp_preference_id = p_pref_id, mp_init_point = p_init_point, mp_sandbox_init_point = p_sandbox_init_point,
           updated_at = now()
     WHERE id = p_pedido_id
    RETURNING * INTO v_o;
    v_reutilizada := false;
    PERFORM auditar_desde_sql(v_o.customer_id, 'PAGO_PREFERENCIA_CREADA', 'PEDIDO', p_pedido_id::text,
      jsonb_build_object('pedidoId', p_pedido_id, 'preferenciaId', p_pref_id), p_ctx);
  END IF;
  RETURN jsonb_build_object('id', v_o.mp_preference_id, 'init_point', v_o.mp_init_point,
                            'sandbox_init_point', v_o.mp_sandbox_init_point, 'reutilizada', v_reutilizada);
END;
$$;--> statement-breakpoint

-- Cancelación del cliente de un pedido sin pagar = expiración anticipada (spec 008, decisión del usuario).
-- `resultado`: OK | NO_PAGABLE.
CREATE FUNCTION "public"."cancelar_pedido_no_pagado"(p_pedido_id uuid, p_cliente_id uuid, p_ctx jsonb DEFAULT '{}'::jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_o record;
BEGIN
  SELECT * INTO v_o FROM orders WHERE id = p_pedido_id AND customer_id = p_cliente_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  IF v_o.payment_status = 'EXPIRADO' THEN
    RETURN jsonb_build_object('resultado', 'OK', 'estado_pago', 'EXPIRADO');
  END IF;
  IF v_o.payment_status NOT IN ('PENDIENTE_PAGO', 'RECHAZADO_PAGO') THEN
    RETURN jsonb_build_object('resultado', 'NO_PAGABLE', 'estado_pago', v_o.payment_status);
  END IF;
  IF v_o.payment_expires_at < now() THEN
    PERFORM expirar_pedido(p_pedido_id, 'Pago no realizado', 'PEREZOSA', NULL, p_ctx);
  ELSE
    PERFORM expirar_pedido(p_pedido_id, 'Cancelado por el cliente', 'CLIENTE', p_cliente_id, p_ctx);
  END IF;
  RETURN jsonb_build_object('resultado', 'OK', 'estado_pago', 'EXPIRADO');
END;
$$;--> statement-breakpoint

-- Estado de pago, expiración y reembolsos de un pedido del cliente. Con p_expirar (por defecto) aplica la expiración
-- perezosa; `verificar-pago` lo llama con false para comprobar la propiedad SIN expirar antes de aplicar los pagos que
-- el proveedor ya tiene aprobados (un pago hecho a tiempo no debe perderse porque la verificación llegó tarde).
CREATE FUNCTION "public"."obtener_pago_pedido"(p_pedido_id uuid, p_cliente_id uuid, p_expirar boolean DEFAULT true)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_o record;
BEGIN
  SELECT id INTO v_o FROM orders WHERE id = p_pedido_id AND customer_id = p_cliente_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  IF p_expirar THEN
    PERFORM expirar_si_vencido(p_pedido_id);
  END IF;
  SELECT * INTO v_o FROM orders WHERE id = p_pedido_id;
  RETURN jsonb_build_object(
    'pedido_id', v_o.id, 'estado_pago', v_o.payment_status, 'total_cents', v_o.total_cents,
    'shipping_cents', v_o.shipping_cents, 'expira_en', v_o.payment_expires_at,
    'reembolsos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', r.id, 'tipo', r.type, 'subpedido_id', r.sub_order_id, 'monto_cents', r.amount_cents,
               'estado', r.status, 'creado_en', r.created_at) ORDER BY r.created_at, r.id), '[]'::jsonb)
        FROM refunds r WHERE r.order_id = v_o.id));
END;
$$;--> statement-breakpoint

-- Idempotencia de las notificaciones (UNIQUE(request_id)). nuevo=true si es la primera vez que se ve.
CREATE FUNCTION "public"."registrar_evento_webhook"(p_request_id text, p_mp_payment_id text, p_topic text)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_procesado timestamptz;
BEGIN
  INSERT INTO webhook_events (request_id, mp_payment_id, topic)
  VALUES (p_request_id, p_mp_payment_id, p_topic)
  ON CONFLICT (request_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('nuevo', true, 'procesado', false);
  END IF;
  SELECT processed_at INTO v_procesado FROM webhook_events WHERE request_id = p_request_id;
  RETURN jsonb_build_object('nuevo', false, 'procesado', v_procesado IS NOT NULL);
END;
$$;--> statement-breakpoint

CREATE FUNCTION "public"."marcar_evento_procesado"(p_request_id text, p_resultado text) RETURNS void
  LANGUAGE sql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  UPDATE webhook_events SET processed_at = now(), result = p_resultado
   WHERE request_id = p_request_id AND processed_at IS NULL;
$$;--> statement-breakpoint

-- Crea el reembolso SOLICITADO de un pago (interna). Devuelve su id. La API lo ejecuta tras confirmar.
CREATE FUNCTION "public"."crear_reembolso"(
  p_pedido_id uuid, p_subpedido_id uuid, p_pago_id uuid, p_tipo text, p_monto_cents bigint,
  p_solicitante uuid, p_ctx jsonb
) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_pago record;
  v_comprometido bigint;
  v_id uuid;
BEGIN
  SELECT amount_cents INTO v_pago FROM payments WHERE id = p_pago_id;
  SELECT coalesce(sum(amount_cents), 0) INTO v_comprometido FROM refunds WHERE payment_id = p_pago_id;
  IF v_comprometido + p_monto_cents > v_pago.amount_cents THEN
    RAISE EXCEPTION 'OPERACION_NO_PERMITIDA' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('regla', 'REEMBOLSO_EXCEDE_PAGO')::text;
  END IF;
  INSERT INTO refunds (order_id, sub_order_id, payment_id, type, amount_cents, requested_by)
  VALUES (p_pedido_id, p_subpedido_id, p_pago_id, p_tipo, p_monto_cents, p_solicitante)
  RETURNING id INTO v_id;
  PERFORM auditar_desde_sql(p_solicitante, 'REEMBOLSO_SOLICITADO', 'REEMBOLSO', v_id::text,
    jsonb_build_object('pedidoId', p_pedido_id, 'reembolsoId', v_id, 'tipo', p_tipo, 'montoCents', p_monto_cents), p_ctx);
  RETURN v_id;
END;
$$;--> statement-breakpoint

-- registrar_pago (research R5): aplica un pago ya consultado al proveedor. Es la copia en SQL de `decidirPago`
-- (payments/domain/estado-pago.ts); una prueba de integración compara ambas. Idempotente por mp_payment_id.
-- Devuelve { resultado, estado_pago, cambio, reembolso_id? } con resultado en
-- APLICADO | REGISTRADO | DUPLICADO | TARDIO | INCIDENCIA | SIN_CAMBIO.
CREATE FUNCTION "public"."registrar_pago"(
  p_pedido_id uuid, p_mp_payment_id text, p_status text, p_status_detail text, p_monto_cents bigint,
  p_moneda text, p_aprobado_en timestamptz, p_ctx jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_o record;
  v_pago record;
  v_status text;
  v_vencido boolean;
  v_outcome text := 'REGISTRADO';
  v_motivo text;
  v_causa text;
  v_pago_id uuid;
  v_reembolso_id uuid;
  v_tipo text;
  v_estado_antes text;
  v_estado_final text;
BEGIN
  SELECT * INTO v_o FROM orders WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM auditar_desde_sql(NULL, 'PAGO_INCIDENCIA', 'PAGO', left(p_mp_payment_id, 100),
      jsonb_build_object('pedidoId', NULL, 'mpPaymentId', left(p_mp_payment_id, 100), 'motivo', 'REFERENCIA'), p_ctx);
    RETURN jsonb_build_object('resultado', 'INCIDENCIA', 'estado_pago', NULL, 'cambio', false);
  END IF;
  v_estado_antes := v_o.payment_status;

  v_status := CASE WHEN p_status IN ('approved', 'rejected', 'pending', 'in_process', 'authorized', 'cancelled',
                                     'refunded', 'charged_back', 'in_mediation') THEN p_status ELSE 'desconocido' END;

  SELECT * INTO v_pago FROM payments WHERE mp_payment_id = p_mp_payment_id FOR UPDATE;
  IF FOUND THEN
    IF v_pago.order_id <> p_pedido_id THEN
      PERFORM auditar_desde_sql(v_o.customer_id, 'PAGO_INCIDENCIA', 'PEDIDO', p_pedido_id::text,
        jsonb_build_object('pedidoId', p_pedido_id, 'mpPaymentId', left(p_mp_payment_id, 100), 'motivo', 'REFERENCIA'), p_ctx);
      RETURN jsonb_build_object('resultado', 'INCIDENCIA', 'estado_pago', v_o.payment_status, 'cambio', false);
    END IF;
    IF v_pago.status = v_status THEN
      RETURN jsonb_build_object('resultado', 'SIN_CAMBIO', 'estado_pago', v_o.payment_status, 'cambio', false);
    END IF;
  END IF;

  v_vencido := v_o.payment_expires_at IS NOT NULL AND now() > v_o.payment_expires_at;

  IF v_o.payment_status = 'NO_APLICA' THEN
    IF v_status = 'approved' THEN
      v_outcome := 'INCIDENCIA'; v_motivo := 'SIN_COBRO';
    END IF;
  ELSIF v_status = 'approved' THEN
    IF p_moneda <> 'PEN' THEN
      v_outcome := 'INCIDENCIA'; v_motivo := 'MONEDA';
    ELSIF p_monto_cents <> v_o.total_cents THEN
      v_outcome := 'INCIDENCIA'; v_motivo := 'MONTO';
    ELSIF v_o.payment_status IN ('PAGADO', 'REEMBOLSADO_PARCIAL', 'REEMBOLSADO') THEN
      v_outcome := 'DUPLICADO'; v_causa := 'DUPLICADO';
    ELSIF v_o.payment_status = 'EXPIRADO' THEN
      v_outcome := 'TARDIO'; v_causa := 'EXPIRADO';
    ELSIF NOT v_vencido OR (p_aprobado_en IS NOT NULL AND p_aprobado_en <= v_o.payment_expires_at) THEN
      v_outcome := 'APLICADO';
    ELSE
      v_outcome := 'TARDIO'; v_causa := 'VENCIDO_AL_APROBAR';
    END IF;
  END IF;

  -- Guardar el pago (una sola fila por mp_payment_id). Un REGISTRADO nunca pisa el resultado ya decidido.
  INSERT INTO payments (order_id, mp_payment_id, status, status_detail, amount_cents, currency, approved_at, outcome)
  VALUES (p_pedido_id, p_mp_payment_id, v_status, left(p_status_detail, 100), p_monto_cents, p_moneda,
          p_aprobado_en, v_outcome)
  ON CONFLICT (mp_payment_id) DO UPDATE
     SET status = EXCLUDED.status, status_detail = EXCLUDED.status_detail, amount_cents = EXCLUDED.amount_cents,
         currency = EXCLUDED.currency, approved_at = coalesce(EXCLUDED.approved_at, payments.approved_at),
         outcome = CASE WHEN EXCLUDED.outcome = 'REGISTRADO' THEN payments.outcome ELSE EXCLUDED.outcome END,
         updated_at = now()
  RETURNING id INTO v_pago_id;

  IF v_outcome = 'INCIDENCIA' THEN
    PERFORM auditar_desde_sql(v_o.customer_id, 'PAGO_INCIDENCIA', 'PEDIDO', p_pedido_id::text,
      jsonb_strip_nulls(jsonb_build_object('pedidoId', p_pedido_id, 'mpPaymentId', left(p_mp_payment_id, 100),
        'motivo', v_motivo, 'esperadoCents', v_o.total_cents, 'recibidoCents', p_monto_cents)), p_ctx);
  ELSIF v_outcome = 'APLICADO' THEN
    UPDATE orders SET payment_status = 'PAGADO', paid_at = now(), updated_at = now() WHERE id = p_pedido_id;
    PERFORM auditar_desde_sql(v_o.customer_id, 'PAGO_APROBADO', 'PEDIDO', p_pedido_id::text,
      jsonb_build_object('pedidoId', p_pedido_id, 'mpPaymentId', left(p_mp_payment_id, 100), 'montoCents', p_monto_cents), p_ctx);
  ELSIF v_outcome IN ('DUPLICADO', 'TARDIO') THEN
    IF v_causa = 'VENCIDO_AL_APROBAR' THEN
      PERFORM expirar_pedido(p_pedido_id, 'Pago no realizado', 'PEREZOSA', NULL, p_ctx);
    END IF;
    -- Un solo reembolso TOTAL por pedido; los demás pagos sobrantes se registran como DUPLICADO.
    v_tipo := CASE WHEN v_outcome = 'TARDIO'
                        AND NOT EXISTS (SELECT 1 FROM refunds WHERE order_id = p_pedido_id AND type = 'TOTAL')
                   THEN 'TOTAL' ELSE 'DUPLICADO' END;
    SELECT id INTO v_reembolso_id FROM refunds WHERE payment_id = v_pago_id AND type IN ('TOTAL', 'DUPLICADO');
    IF v_reembolso_id IS NULL THEN
      v_reembolso_id := crear_reembolso(p_pedido_id, NULL, v_pago_id, v_tipo, p_monto_cents, NULL, p_ctx);
    END IF;
    IF v_outcome = 'DUPLICADO' THEN
      PERFORM auditar_desde_sql(v_o.customer_id, 'PAGO_DUPLICADO', 'PEDIDO', p_pedido_id::text,
        jsonb_build_object('pedidoId', p_pedido_id, 'mpPaymentId', left(p_mp_payment_id, 100), 'reembolsoId', v_reembolso_id), p_ctx);
    ELSE
      PERFORM auditar_desde_sql(v_o.customer_id, 'PAGO_TARDIO', 'PEDIDO', p_pedido_id::text,
        jsonb_build_object('pedidoId', p_pedido_id, 'mpPaymentId', left(p_mp_payment_id, 100),
                           'reembolsoId', v_reembolso_id, 'causa', v_causa), p_ctx);
    END IF;
  ELSIF v_o.payment_status IN ('PENDIENTE_PAGO', 'RECHAZADO_PAGO') THEN
    -- Pagos no aprobados de un pedido todavía pagable.
    IF v_vencido THEN
      PERFORM expirar_pedido(p_pedido_id, 'Pago no realizado', 'PEREZOSA', NULL, p_ctx);
    ELSIF v_status IN ('rejected', 'cancelled') THEN
      IF v_o.payment_status = 'PENDIENTE_PAGO' THEN
        UPDATE orders SET payment_status = 'RECHAZADO_PAGO', updated_at = now() WHERE id = p_pedido_id;
        PERFORM auditar_desde_sql(v_o.customer_id, 'PAGO_RECHAZADO', 'PEDIDO', p_pedido_id::text,
          jsonb_build_object('pedidoId', p_pedido_id, 'mpPaymentId', left(p_mp_payment_id, 100), 'estado', v_status), p_ctx);
      END IF;
    ELSIF v_status IN ('pending', 'in_process', 'authorized') THEN
      IF v_o.payment_status = 'RECHAZADO_PAGO' THEN
        UPDATE orders SET payment_status = 'PENDIENTE_PAGO', updated_at = now() WHERE id = p_pedido_id;
      END IF;
      PERFORM auditar_desde_sql(v_o.customer_id, 'PAGO_PENDIENTE', 'PEDIDO', p_pedido_id::text,
        jsonb_build_object('pedidoId', p_pedido_id, 'mpPaymentId', left(p_mp_payment_id, 100), 'estado', v_status), p_ctx);
    END IF;
  END IF;

  SELECT payment_status INTO v_estado_final FROM orders WHERE id = p_pedido_id;
  RETURN jsonb_strip_nulls(jsonb_build_object(
    'resultado', v_outcome, 'estado_pago', v_estado_final,
    'cambio', v_estado_final <> v_estado_antes, 'reembolso_id', v_reembolso_id));
END;
$$;--> statement-breakpoint

-- Reembolso completado en el proveedor: guarda su id y, si procede, avanza el estado de pago del pedido
-- (REEMBOLSADO_PARCIAL / REEMBOLSADO) cuando el dinero ya se devolvió (research R6). Idempotente.
CREATE FUNCTION "public"."completar_reembolso"(p_reembolso_id uuid, p_mp_refund_id text, p_ctx jsonb DEFAULT '{}'::jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_orden uuid;
  v_r record;
  v_o record;
  v_pagado bigint;
  v_devuelto bigint;
  v_nuevo text;
BEGIN
  SELECT order_id INTO v_orden FROM refunds WHERE id = p_reembolso_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  SELECT * INTO v_o FROM orders WHERE id = v_orden FOR UPDATE;
  SELECT * INTO v_r FROM refunds WHERE id = p_reembolso_id FOR UPDATE;
  IF v_r.status = 'COMPLETADO' THEN
    RETURN jsonb_build_object('reembolso_id', v_r.id, 'estado_pago', v_o.payment_status);
  END IF;

  UPDATE refunds
     SET status = 'COMPLETADO', mp_refund_id = left(p_mp_refund_id, 100), error_code = NULL,
         completed_at = now(), updated_at = now()
   WHERE id = p_reembolso_id;

  SELECT amount_cents INTO v_pagado FROM payments WHERE id = v_r.payment_id;
  SELECT coalesce(sum(amount_cents), 0) INTO v_devuelto FROM refunds
   WHERE payment_id = v_r.payment_id AND status = 'COMPLETADO';

  v_nuevo := v_o.payment_status;
  IF v_r.type = 'TOTAL' AND v_o.payment_status = 'EXPIRADO' THEN
    v_nuevo := 'REEMBOLSADO';
  ELSIF v_r.type IN ('SUBPEDIDO', 'ENVIO') AND v_o.payment_status IN ('PAGADO', 'REEMBOLSADO_PARCIAL') THEN
    v_nuevo := CASE WHEN v_devuelto >= v_pagado THEN 'REEMBOLSADO' ELSE 'REEMBOLSADO_PARCIAL' END;
  END IF;
  IF v_nuevo <> v_o.payment_status THEN
    UPDATE orders SET payment_status = v_nuevo, updated_at = now() WHERE id = v_orden;
  END IF;

  PERFORM auditar_desde_sql(NULL, 'REEMBOLSO_COMPLETADO', 'REEMBOLSO', p_reembolso_id::text,
    jsonb_build_object('pedidoId', v_orden, 'reembolsoId', p_reembolso_id, 'mpRefundId', left(p_mp_refund_id, 100),
                       'estadoPago', v_nuevo), p_ctx);
  RETURN jsonb_build_object('reembolso_id', p_reembolso_id, 'estado_pago', v_nuevo);
END;
$$;--> statement-breakpoint

CREATE FUNCTION "public"."fallar_reembolso"(p_reembolso_id uuid, p_error_code text, p_ctx jsonb DEFAULT '{}'::jsonb)
  RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_orden uuid;
  v_r record;
  v_codigo text;
BEGIN
  SELECT order_id INTO v_orden FROM refunds WHERE id = p_reembolso_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  PERFORM 1 FROM orders WHERE id = v_orden FOR UPDATE;
  SELECT * INTO v_r FROM refunds WHERE id = p_reembolso_id FOR UPDATE;
  IF v_r.status = 'COMPLETADO' THEN
    RETURN;
  END IF;
  -- Solo un código sanitizado: nunca el texto del proveedor.
  v_codigo := CASE WHEN p_error_code ~ '^[A-Z_]{1,60}$' THEN p_error_code ELSE 'ERROR' END;
  UPDATE refunds SET status = 'FALLIDO', error_code = v_codigo, attempts = attempts + 1, updated_at = now()
   WHERE id = p_reembolso_id;
  PERFORM auditar_desde_sql(NULL, 'REEMBOLSO_FALLIDO', 'REEMBOLSO', p_reembolso_id::text,
    jsonb_build_object('pedidoId', v_orden, 'reembolsoId', p_reembolso_id, 'codigoError', v_codigo), p_ctx);
END;
$$;--> statement-breakpoint

-- Reintento por el admin: FALLIDO (o SOLICITADO atascado más de 2 min) vuelve a SOLICITADO con la MISMA clave de
-- idempotencia; la API vuelve a llamar al proveedor. Dos reintentos a la vez: el segundo ve un SOLICITADO reciente.
CREATE FUNCTION "public"."reintentar_reembolso"(p_reembolso_id uuid, p_actor_id uuid, p_ctx jsonb DEFAULT '{}'::jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_orden uuid;
  v_r record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_actor_id AND role::text = 'ADMIN') THEN
    RAISE EXCEPTION 'ACCESO_DENEGADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  SELECT order_id INTO v_orden FROM refunds WHERE id = p_reembolso_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ENCONTRADO' USING ERRCODE = 'P0001', DETAIL = '{}';
  END IF;
  PERFORM 1 FROM orders WHERE id = v_orden FOR UPDATE;
  SELECT * INTO v_r FROM refunds WHERE id = p_reembolso_id FOR UPDATE;
  IF v_r.status = 'COMPLETADO'
     OR (v_r.status = 'SOLICITADO' AND v_r.updated_at > now() - interval '2 minutes') THEN
    RAISE EXCEPTION 'TRANSICION_INVALIDA' USING ERRCODE = 'P0001',
      DETAIL = jsonb_build_object('estadoActual', v_r.status, 'accion', 'REINTENTAR')::text;
  END IF;
  UPDATE refunds SET status = 'SOLICITADO', error_code = NULL, updated_at = now() WHERE id = p_reembolso_id;
  PERFORM auditar_desde_sql(p_actor_id, 'REEMBOLSO_REINTENTADO', 'REEMBOLSO', p_reembolso_id::text,
    jsonb_build_object('pedidoId', v_orden, 'reembolsoId', p_reembolso_id, 'intentos', v_r.attempts), p_ctx);
  RETURN jsonb_build_object('reembolso_id', p_reembolso_id, 'estado', 'SOLICITADO');
END;
$$;--> statement-breakpoint

-- cambiar_estado_subpedido v2 (spec 008). Misma firma que la de la 005 (se reemplaza). Cambios:
--  * el comerciante solo ve y actúa sobre subpedidos de pedidos pagados (PAGADO, REEMBOLSADO_PARCIAL, NO_APLICA, o
--    REEMBOLSADO con paid_at: historial); un pedido nunca pagado responde 404;
--  * PENDIENTE → LISTO directo (ACEPTADO queda opcional) y rechazo también desde ACEPTADO;
--  * el cliente solo cancela un subpedido de un pedido pagado (sin pagar se cancela el pedido entero);
--  * rechazar/cancelar un subpedido de un pedido pagado crea el reembolso SOLICITADO del subtotal en la misma
--    transacción, y el del envío si ya no queda ningún subpedido vivo. La API los ejecuta tras confirmar.
-- p_accion: ACEPTAR, RECHAZAR, MARCAR_LISTO, ENTREGAR, CANCELAR. Devuelve además `reembolsos` (ids).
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

-- Privilegios (patrón de la 005): ninguna función nueva es ejecutable por PUBLIC, anon ni authenticated; solo el
-- propietario (la conexión de servidor de la API) y service_role. `expirar_pedido` y `crear_reembolso` son
-- internas: ni siquiera service_role. El bloque de roles se omite en la BD local de Docker, que no tiene los
-- roles de Supabase.
DO $$
DECLARE
  f record;
  v_rol text;
  v_publicas text[] := ARRAY['expirar_pedidos_no_pagados', 'expirar_si_vencido', 'preparar_pago',
    'registrar_preferencia', 'cancelar_pedido_no_pagado', 'obtener_pago_pedido', 'registrar_evento_webhook',
    'marcar_evento_procesado', 'registrar_pago', 'completar_reembolso', 'fallar_reembolso',
    'reintentar_reembolso', 'crear_pedido'];
  v_todas text[] := v_publicas || ARRAY['expirar_pedido', 'crear_reembolso'];
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS firma, p.proname AS nombre
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = ANY (v_todas) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.firma);
    FOREACH v_rol IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_rol) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f.firma, v_rol);
      END IF;
    END LOOP;
    IF f.nombre = ANY (v_publicas) AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.firma);
    END IF;
  END LOOP;
END
$$;--> statement-breakpoint
COMMENT ON FUNCTION "public"."registrar_pago"(uuid, text, text, text, bigint, text, timestamptz, jsonb) IS 'Aplica un pago ya consultado al proveedor: idempotente por mp_payment_id; pagado, rechazado, incidencia, duplicado o tardío con reembolso (spec 008).';--> statement-breakpoint
COMMENT ON FUNCTION "public"."expirar_pedidos_no_pagados"(integer) IS 'Barrido de pedidos no pagados vencidos: cancela subpedidos y devuelve el stock (spec 008). Lo programa pg_cron.';
