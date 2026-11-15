# Modelo de datos: Marketplace público, carrito y pedidos

Migración **aditiva** `supabase/migrations/<timestamp>_marketplace_pedidos.sql`. Todas las tablas nuevas tienen
RLS activado y sin políticas (solo la API accede, principio III). Drizzle define las tablas en
`apps/api/src/modules/{orders,inventory}/infrastructure/schema.ts`; la vista, las funciones, las extensiones y los
privilegios se añaden a mano en el mismo archivo SQL (ADR-006). No hay tabla de carrito (vive en el cliente).

## Objetos de apoyo (no son tablas)

| Objeto                          | Qué es                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `unaccent`, `pg_trgm`           | Extensiones (creadas si faltan). Plan B: sin extensión, ver research R9                                          |
| `normalizar_busqueda(text)`     | `IMMUTABLE`: minúsculas y sin tildes. Base de `search_name` y de la búsqueda                                     |
| `products.search_name`          | Columna **nueva** en `products` (`GENERATED ALWAYS AS (normalizar_busqueda(name)) STORED`) + índice GIN trigrama |
| `v_puestos_publicos`            | Vista de `market`: puestos `ACTIVO` con comerciante `ACTIVA`, con tienda y sector (research R8)                  |
| `inventario_descontar(...)`     | Auxiliar de `inventory`: `UPDATE … WHERE stock >= n`, movimiento y auditoría `STOCK_DESCONTADO`                  |
| `inventario_devolver(...)`      | Auxiliar de `inventory`: suma stock, movimiento y auditoría `STOCK_DEVUELTO`                                     |
| `crear_pedido(...)`             | Función de `orders` (research R3)                                                                                |
| `cambiar_estado_subpedido(...)` | Función de `orders` (research R4)                                                                                |

Las funciones son `SECURITY DEFINER`, con `SET search_path = public, pg_temp`, y con `EXECUTE` revocado a
`PUBLIC`, `anon` y `authenticated` (research R2).

## `orders` (módulo `orders`)

| Columna                    | Tipo                 | Reglas                                                                          |
| -------------------------- | -------------------- | ------------------------------------------------------------------------------- |
| `id`                       | uuid PK              | `gen_random_uuid()`                                                             |
| `customer_id`              | uuid NOT NULL        | FK → `users(id)` ON DELETE RESTRICT (red de seguridad; `orders` no lee `users`) |
| `customer_name`            | text NOT NULL        | Copia del nombre al crear (para que el comerciante sepa para quién preparar)    |
| `total_cents`              | bigint NOT NULL      | `CHECK > 0`; suma de los subtotales de sus subpedidos                           |
| `payment_status`           | text NOT NULL        | default `'NO_APLICA'`; `CHECK IN ('NO_APLICA')` (la 008+009 ampliará la lista)  |
| `delivery_method`          | text NOT NULL        | default `'RECOJO'`; `CHECK IN ('RECOJO')`                                       |
| `idempotency_key`          | uuid NOT NULL        | Clave del intento de checkout                                                   |
| `request_hash`             | text NOT NULL        | md5 de las líneas normalizadas; detecta la misma clave con otro contenido       |
| `created_at`, `updated_at` | timestamptz NOT NULL | default `now()`                                                                 |

Índices: `UNIQUE (customer_id, idempotency_key)` → `orders_idempotencia_uidx`; `(customer_id, created_at DESC,
id DESC)` → `orders_cliente_idx` (Mis pedidos); `(created_at DESC, id DESC)` → `orders_fecha_idx` (listado admin).

El estado general **no se guarda**: se deriva de los subpedidos (research R7).

## `sub_orders` (módulo `orders`)

| Columna                    | Tipo                 | Reglas                                                                                                                     |
| -------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `id`                       | uuid PK              | `gen_random_uuid()`                                                                                                        |
| `order_id`                 | uuid NOT NULL        | FK → `orders(id)` ON DELETE RESTRICT                                                                                       |
| `stall_id`                 | uuid NOT NULL        | FK → `stalls(id)` ON DELETE RESTRICT (red de seguridad; `orders` no lee `stalls`)                                          |
| `stall_code`               | text NOT NULL        | Copia al crear (p. ej. `FRU-01`)                                                                                           |
| `stall_name`               | text NOT NULL        | Copia del nombre de la tienda al crear                                                                                     |
| `status`                   | text NOT NULL        | default `'PENDIENTE'`; `CHECK IN ('PENDIENTE','ACEPTADO','LISTO','ENTREGADO','CANCELADO','RECHAZADO')`                     |
| `subtotal_cents`           | bigint NOT NULL      | `CHECK > 0`; suma de sus ítems                                                                                             |
| `reason`                   | text                 | Motivo del rechazo; `CHECK` de longitud 5–200; obligatorio si `status = 'RECHAZADO'` (`CHECK`) y nulo en los demás estados |
| `created_at`, `updated_at` | timestamptz NOT NULL | default `now()`                                                                                                            |

Índices: `UNIQUE (order_id, stall_id)` (un subpedido por puesto); `(stall_id, status, created_at DESC, id DESC)`
→ `sub_orders_puesto_idx` (bandeja del comerciante con filtro de estado); `(order_id)` (FK).

## `order_items` (módulo `orders`)

| Columna            | Tipo                   | Reglas                                                                                                                         |
| ------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `id`               | uuid PK                | `gen_random_uuid()`                                                                                                            |
| `sub_order_id`     | uuid NOT NULL          | FK → `sub_orders(id)` ON DELETE RESTRICT                                                                                       |
| `product_id`       | uuid NOT NULL          | FK → `products(id)` ON DELETE RESTRICT (los productos nunca se borran, 003)                                                    |
| `product_name`     | text NOT NULL          | Snapshot del nombre                                                                                                            |
| `sale_mode`        | text NOT NULL          | Snapshot; `CHECK IN ('POR_UNIDAD','POR_KILO')`                                                                                 |
| `unit_price_cents` | integer NOT NULL       | Snapshot del precio vigente al confirmar; `CHECK > 0`                                                                          |
| `quantity`         | numeric(10,3) NOT NULL | `CHECK > 0`; `POR_UNIDAD ⇒ quantity = trunc(quantity)`; `POR_KILO ⇒ quantity >= 0.25 AND (quantity * 4) = trunc(quantity * 4)` |
| `subtotal_cents`   | integer NOT NULL       | `CHECK > 0`; `round(unit_price_cents × quantity)` (research R6)                                                                |

Índices: `UNIQUE (sub_order_id, product_id)`; `(product_id)` (FK y consultas por producto).

## `stock_movements` (módulo `inventory`)

| Columna        | Tipo                   | Reglas                                                                                                 |
| -------------- | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `id`           | bigint PK              | identidad                                                                                              |
| `product_id`   | uuid NOT NULL          | FK → `products(id)` ON DELETE RESTRICT                                                                 |
| `type`         | text NOT NULL          | `CHECK IN ('DESCUENTO','DEVOLUCION')` (`'AJUSTE'` queda reservado, research R18)                       |
| `quantity`     | numeric(10,3) NOT NULL | `CHECK > 0` (el signo lo da `type`)                                                                    |
| `stock_before` | numeric(10,3) NOT NULL | Stock antes del movimiento                                                                             |
| `stock_after`  | numeric(10,3) NOT NULL | `CHECK stock_after >= 0`; coherente con `type` (`DESCUENTO`: before − qty; `DEVOLUCION`: before + qty) |
| `reason`       | text NOT NULL          | `CHECK` longitud 3–300 (p. ej. `Pedido creado`, `Cancelación del cliente`, `Rechazado: <motivo>`)      |
| `sub_order_id` | uuid                   | FK → `sub_orders(id)` ON DELETE RESTRICT; referencia al origen                                         |
| `actor_id`     | uuid                   | Quién lo causó (cliente o comerciante)                                                                 |
| `created_at`   | timestamptz NOT NULL   | default `now()`                                                                                        |

Índices: `(product_id, created_at DESC)`; `(sub_order_id)`. Solo se inserta (triggers de solo inserción como
`audit_log`, si el costo de la migración lo permite; si no, `REVOKE UPDATE, DELETE` y prueba de que ninguna ruta
los emite).

Invariante verificable (SC-003): para cada producto, `stock_final = stock_inicial − Σ DESCUENTO + Σ DEVOLUCION` (sin
ajustes manuales intermedios), y `Σ DESCUENTO` de la prueba concurrente = stock inicial − final.

## Cambios a objetos existentes

- `audit_log`: `DROP` + `ADD` de `audit_log_action_valida` con **48** acciones (las 40 vigentes + `PEDIDO_CREADO`,
  `SUBPEDIDO_ACEPTADO`, `SUBPEDIDO_RECHAZADO`, `SUBPEDIDO_LISTO`, `SUBPEDIDO_ENTREGADO`, `PEDIDO_CANCELADO`,
  `STOCK_DESCONTADO`, `STOCK_DEVUELTO`). El esquema Drizzle lo toma de `ACCIONES_AUDITORIA` (shared), así que
  `db:generate` produce el `DROP`/`ADD`.
- `products`: solo se **añade** `search_name` (generada) y su índice. Sin cambios de datos.

## Estados y transiciones (subpedido)

```
PENDIENTE --ACEPTAR (comerciante)--> ACEPTADO --MARCAR_LISTO (comerciante)--> LISTO --ENTREGAR (comerciante)--> ENTREGADO
    |--RECHAZAR (comerciante, con motivo)--> RECHAZADO   (devuelve stock)
    '--CANCELAR (cliente)------------------> CANCELADO   (devuelve stock)
```

`ENTREGADO`, `CANCELADO` y `RECHAZADO` son finales. Cualquier otra transición → 409 `TRANSICION_INVALIDA`.

**Estado derivado del pedido:** `PENDIENTE`, `EN_PROCESO`, `LISTO`, `ENTREGADO`, `CANCELADO` (research R7).

## Detalle de auditoría (ver research R11)

| Acción                | Entidad     | `details`                                                                                           |
| --------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `PEDIDO_CREADO`       | `PEDIDO`    | `{ totalCentimos, subpedidos, lineas }`                                                             |
| `STOCK_DESCONTADO`    | `PRODUCTO`  | `{ puestoId, pedidoId, subpedidoId, cantidad, anterior, nuevo }`                                    |
| `SUBPEDIDO_ACEPTADO`  | `SUBPEDIDO` | `{ pedidoId, puestoId }`                                                                            |
| `SUBPEDIDO_LISTO`     | `SUBPEDIDO` | `{ pedidoId, puestoId }`                                                                            |
| `SUBPEDIDO_ENTREGADO` | `SUBPEDIDO` | `{ pedidoId, puestoId }`                                                                            |
| `SUBPEDIDO_RECHAZADO` | `SUBPEDIDO` | `{ pedidoId, puestoId, motivo }`                                                                    |
| `PEDIDO_CANCELADO`    | `SUBPEDIDO` | `{ pedidoId, puestoId, pedidoCancelado }`                                                           |
| `STOCK_DEVUELTO`      | `PRODUCTO`  | `{ puestoId, pedidoId, subpedidoId, cantidad, anterior, nuevo, causa: 'CANCELADO' \| 'RECHAZADO' }` |

Los objetos son estrictos y no llevan datos personales (solo ids y cifras).

## Vistas de lectura (DTO, ver contratos)

- **Producto público:** `id`, `name`, `description`, `presentation`, `saleMode`, `priceCents`, `available`,
  `images[≤3]` (principal primero, con URL pública), `category { id, name }`, `store { stallId, code, name }`.
  Sin `stock`, sin `status`.
- **Pedido:** `id`, `createdAt`, `totalCents`, `status` (derivado), `paymentStatus`, `deliveryMethod`,
  `subOrders[] { id, stall { id, code, name }, status, subtotalCents, reason?, items[] }`.
- **Ítem:** `productId`, `name`, `saleMode`, `unitPriceCents`, `quantity` (texto decimal), `subtotalCents`.
