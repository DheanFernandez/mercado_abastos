# Escalabilidad

Cómo crece AyacuchoMarket sin reescribirse (criterios 8, 9, 10 y 11). Principio económico de la
[ficha maestra §14](00-ficha-maestra/ficha-maestra.md) y de [ADR-005](arquitectura/adr/ADR-005-despliegue-y-escalabilidad.md):
no se paga infraestructura para una demanda que todavía no existe; la arquitectura sí permite crecer cambiando
configuración, no código.

## Diagrama de despliegue

```mermaid
flowchart TB
    U["Clientes · comerciantes · repartidores<br/>(celulares, PWA)"]

    subgraph CF["Cloudflare · dominio ayacuchomarket.com"]
        DNS["DNS<br/>CNAME @ → Vercel<br/>CNAME www → Vercel<br/>CNAME api → Render"]
    end

    subgraph VERCEL["Vercel · www.ayacuchomarket.com"]
        EDGE["CDN / Edge global<br/>estáticos, JS, imágenes y HTML prerrenderizado"]
        NEXT["Next.js 16 (App Router)<br/>funciones serverless: render dinámico"]
        PROXY["proxy.ts<br/>reenvía /api/* a la API<br/>+ cabecera x-origin-secret"]
        EDGE --> NEXT --> PROXY
    end

    subgraph RENDER["Render · api.ayacuchomarket.com"]
        direction LR
        API1["API NestJS #1<br/>stateless (JWT)"]
        API2["API NestJS #2…N<br/>(escalado horizontal,<br/>no es necesario hoy)"]
        WK["Workers BullMQ<br/>(en el mismo proceso)"]
    end

    subgraph UPSTASH["Upstash · Redis"]
        RC["Caché del catálogo (60 s)<br/>rate limiting · marcas de sesión"]
        RQ["Colas BullMQ<br/>(correo, recuperación)"]
    end

    subgraph SUPA["Supabase"]
        POOL["Pooler (Supavisor)<br/>Session mode"]
        PG[("PostgreSQL<br/>fuente de verdad<br/>índices · FOR UPDATE")]
        ST["Storage<br/>imágenes"]
        POOL --> PG
    end

    MP["Mercado Pago<br/>(Sandbox)"]

    U --> DNS
    DNS --> EDGE
    DNS -->|api.ayacuchomarket.com| API1
    PROXY -->|HTTPS| API1
    PROXY -.-> API2
    API1 --> RC
    API1 --> RQ
    WK --> RQ
    API1 --> POOL
    API2 -.-> POOL
    API1 --> ST
    API1 <--> MP
    PG -. "réplicas de lectura<br/>(trabajo futuro)" .-> PG
```

Líneas punteadas = capacidad prevista que hoy no está activada.

## 1. Frontend (Vercel)

| Aspecto                   | Cómo está                                                                                                                                                                                                                                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Edge / CDN**            | Vercel sirve los estáticos (`/_next/static`, imágenes, fuentes, el _shell_ HTML prerrenderizado) desde su red global; no consumen la API ni el servidor de Next. Crece solo con el tráfico.                                                                                                                             |
| **SSR / prerender**       | App Router con `cacheComponents: true` y `partialPrefetching: true` ([`next.config.ts`](../apps/web/next.config.ts)). Las páginas son en su mayoría componentes de cliente (`'use client'`) que cargan sus datos desde la API; el HTML base se prerrenderiza y se cachea en el CDN.                                     |
| **ISR**                   | Next lo permite, pero **hoy no se usa** (no hay `revalidate`, `'use cache'` ni `cacheLife` en `apps/web/src`). El catálogo público se cachea en la API (Redis, ver [`cache.md`](cache.md)), no en la web.                                                                                                               |
| **`proxy.ts`**            | [`apps/web/src/proxy.ts`](../apps/web/src/proxy.ts) reescribe `/api/*` hacia `API_ORIGIN` y añade `x-origin-secret`, con el que la API confía en `x-real-ip` (la IP real del cliente, necesaria para los límites por IP). El navegador solo habla con el origen de la web, así que la cookie de refresh es _same-site_. |
| **Sin caché en el proxy** | [`vercel.json`](../apps/web/vercel.json) pone `x-vercel-enable-rewrite-caching: 0` en `/api/*`: ninguna respuesta de la API queda en la caché de Vercel (ni siquiera con `Cache-Control` público).                                                                                                                      |
| **Escala**                | Serverless: Vercel añade instancias solas. El límite real son los planes (Hobby: ancho de banda y ejecución), no la arquitectura.                                                                                                                                                                                       |

## 2. Backend (Render)

- **API _stateless_.** Autenticación con JWT de 15 min (`jose`); el refresh token se guarda en PostgreSQL, no en
  memoria del proceso. Ninguna petición depende de qué instancia la atienda.
- **Estado compartido fuera del proceso:** PostgreSQL (verdad) y **Redis** (límites por IP, marca de sesión,
  contadores de bloqueo, caché del catálogo, colas). Todas las instancias ven el mismo Redis, así que un
  límite de 20 intentos de login es global, no por instancia.
- **Escalado horizontal en Render:** subir _Instances_ del servicio (plan de pago) o pasar a una instancia más
  grande. No requiere cambios de código. Hoy corre **1 instancia gratuita**: se duerme tras ~15 min sin tráfico
  (arranque en frío de decenas de segundos); el workflow [`keepalive.yml`](../.github/workflows/keepalive.yml) la
  despierta una vez al día.
- **Redis es solo aceleración** (principio V): si cae, la API sigue siendo correcta (cada uso falla en < 1 s y se usa
  el respaldo en PostgreSQL). Cliente con `enableOfflineQueue: false` y `commandTimeout: 500`.
- **Colas BullMQ** ([`bullmq-correo.queue.ts`](../apps/api/src/modules/notifications/infrastructure/bullmq-correo.queue.ts),
  [`bullmq-recuperacion.queue.ts`](../apps/api/src/modules/auth/infrastructure/bullmq-recuperacion.queue.ts)): el envío
  de correos y la recuperación de contraseña salen del camino de la petición. Los workers corren **en el mismo
  proceso** de la API; con varias instancias, BullMQ reparte los trabajos entre ellas (cada trabajo se entrega
  a un solo worker) y los separaría en un servicio _worker_ propio si el trabajo pesado creciera.
- **Pool de conexiones:** `postgres.js` con `max: 10` por instancia. Con N instancias son 10·N conexiones: hay que
  vigilar el tope del pooler de Supabase al escalar.
- **Límite conocido:** la expiración de pedidos no pagados usa `pg_cron` en Supabase (cada 5 min) y, como respaldo,
  expiración perezosa al leer un pedido; no depende de ninguna instancia concreta.

## 3. Base de datos (Supabase PostgreSQL)

### Pooler

La API se conecta por el **Session pooler** de Supabase (`DATABASE_URL`, puerto 5432), no directo. El pool de la
API cierra las conexiones inactivas a los 20 s (`DB_IDLE_TIMEOUT_SECONDS`), antes de que lo haga el pooler, y las
renueva a los 20 min, para que una conexión muerta falle rápido y no cuelgue la petición.

### Concurrencia: `SELECT … FOR UPDATE`

La frontera atómica del stock y de los pagos son funciones SQL que bloquean filas explícitamente
([`marketplace_pedidos.sql`](../supabase/migrations/20261115215330_marketplace_pedidos.sql),
[`pago_mercadopago.sql`](../supabase/migrations/20261129060421_pago_mercadopago.sql),
[`repartidor_entrega.sql`](../supabase/migrations/20261129232804_repartidor_entrega.sql)):

| Operación                                                                            | Bloqueo                                                                                                                                                |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `crear_pedido` (reserva de stock, RB-03)                                             | `SELECT 1 FROM products WHERE id = ANY(v_ids) ORDER BY id FOR UPDATE`: filas de producto **siempre en el mismo orden** → sin interbloqueos (A,B / B,A) |
| `cambiar_estado_subpedido` / `inventario_devolver`                                   | `FOR UPDATE OF so` sobre el subpedido y `ORDER BY id FOR UPDATE` sobre los productos que se devuelven                                                  |
| `registrar_pago` (webhook de Mercado Pago)                                           | `FOR UPDATE` sobre `orders` y sobre `payments` por `mp_payment_id`: dos notificaciones iguales no cobran dos veces                                     |
| `preparar_pago`, `registrar_preferencia`, `cancelar_pedido_no_pagado`                | `FOR UPDATE` sobre el pedido                                                                                                                           |
| `expirar_pedidos_no_pagados`, `expirar_si_vencido`                                   | `FOR UPDATE SKIP LOCKED`: varios procesos expiran lotes distintos sin esperarse                                                                        |
| `crear_reembolso`, `completar_reembolso`, `fallar_reembolso`, `reintentar_reembolso` | `FOR UPDATE` sobre el pedido y el reembolso                                                                                                            |
| `tomar_pedido` y demás de la entrega (RB-04)                                         | bloqueo del pedido: dos repartidores no toman el mismo                                                                                                 |

Comprobado por [`pedidos-concurrencia.e2e-spec.ts`](../apps/api/test/pedidos-concurrencia.e2e-spec.ts) (20 peticiones sobre stock 5 →
5 éxitos y 15 `STOCK_INSUFICIENTE`) y [`pedidos-idempotencia.e2e-spec.ts`](../apps/api/test/pedidos-idempotencia.e2e-spec.ts).
Como el bloqueo vive en PostgreSQL y no en la memoria de la API, **sigue siendo correcto con varias instancias**.

### Índices existentes

Extraídos de [`supabase/migrations/`](../supabase/migrations/) (50 índices explícitos; además hay las `UNIQUE`/`PRIMARY KEY`
de cada tabla, como `users_email_unique`). `U` = único; `parcial` = con `WHERE`.

| Tabla                  | Índice                                                                     | Columnas                                            | Para qué                                                 |
| ---------------------- | -------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------- |
| `users`                | `users_role_status_idx`                                                    | `(role, status)`                                    | listados de usuarios por rol y estado                    |
| `auth_sessions`        | `auth_sessions_user_abiertas_idx`                                          | `(user_id)` parcial: no revocadas                   | sesiones abiertas de un usuario                          |
| `auth_refresh_tokens`  | `auth_refresh_tokens_session_idx`                                          | `(session_id)`                                      | rotación de refresh tokens                               |
| `auth_refresh_tokens`  | `auth_refresh_tokens_vigente_uidx` (U)                                     | `(session_id)` parcial: no rotados                  | un solo refresh vigente por sesión                       |
| `auth_one_time_tokens` | `auth_one_time_tokens_vigente_uidx` (U)                                    | `(user_id, purpose)` parcial: sin usar              | un solo enlace de activación/recuperación vigente        |
| `account_status_log`   | `account_status_log_user_idx`                                              | `(user_id, created_at)`                             | historial de estado de cuenta                            |
| `audit_log`            | `audit_log_occurred_at_idx`                                                | `(occurred_at)`                                     | consulta de auditoría por fecha                          |
| `audit_log`            | `audit_log_action_entity_idx`                                              | `(action, entity_id, occurred_at DESC)`             | auditoría por acción y entidad                           |
| `sectors`              | `sectors_name_uidx` (U)                                                    | `(lower(name))`                                     | nombre de sector único sin distinguir mayúsculas         |
| `stalls`               | `stalls_code_uidx` (U)                                                     | `(code)`                                            | código de puesto único (FRU-01)                          |
| `stalls`               | `stalls_sector_number_uidx` (U)                                            | `(sector_id, number)`                               | número único por sector                                  |
| `stalls`               | `stalls_merchant_idx`                                                      | `(merchant_id)`                                     | puestos de un comerciante                                |
| `stall_assignments`    | `stall_assignments_vigente_uidx` (U)                                       | `(stall_id)` parcial: sin `ended_at`                | un solo comerciante vigente por puesto                   |
| `stall_assignments`    | `stall_assignments_merchant_vigente_idx`                                   | `(merchant_id)` parcial: sin `ended_at`             | puestos vigentes de un comerciante                       |
| `stall_assignments`    | `stall_assignments_stall_idx`                                              | `(stall_id, started_at DESC)`                       | historial de asignaciones                                |
| `stall_status_log`     | `stall_status_log_stall_idx`                                               | `(stall_id, occurred_at DESC)`                      | historial de estado del puesto                           |
| `categories`           | `categories_name_uidx` (U)                                                 | `(lower(name))`                                     | categoría única sin distinguir mayúsculas                |
| `products`             | `products_stall_status_idx`                                                | `(stall_id, status)`                                | productos activos de un puesto (catálogo y tienda)       |
| `products`             | `products_category_idx`                                                    | `(category_id)`                                     | filtro por categoría                                     |
| `products`             | `products_stall_nombre_uidx` (U)                                           | `(stall_id, lower(name), lower(presentation))`      | sin productos duplicados en un puesto                    |
| `products`             | `products_search_name_trgm_idx`                                            | GIN `(search_name gin_trgm_ops)`                    | búsqueda por texto sin tildes (`pg_trgm`)                |
| `product_images`       | `product_images_path_uidx` (U)                                             | `(path)`                                            | una ruta de Storage, una fila                            |
| `product_images`       | `product_images_product_position_uidx` (U)                                 | `(product_id, position)`                            | posiciones únicas (máx. 3 imágenes)                      |
| `product_images`       | `product_images_principal_uidx` (U)                                        | `(product_id)` parcial: `is_primary`                | una sola imagen principal                                |
| `orders`               | `orders_idempotencia_uidx` (U)                                             | `(customer_id, idempotency_key)`                    | doble clic ≠ doble pedido                                |
| `orders`               | `orders_cliente_idx`                                                       | `(customer_id, created_at DESC, id DESC)`           | "mis pedidos" con paginación por cursor                  |
| `orders`               | `orders_fecha_idx`                                                         | `(created_at DESC, id DESC)`                        | listado del admin por fecha                              |
| `orders`               | `orders_por_expirar_idx`                                                   | `(payment_expires_at)` parcial: pendiente/rechazado | expiración de pedidos sin pagar                          |
| `orders`               | `orders_disponibles_idx`                                                   | `(paid_at)` parcial: sin repartidor y pagado        | pedidos disponibles para repartidores                    |
| `orders`               | `orders_repartidor_idx`                                                    | `(courier_id, assigned_at DESC)`                    | entregas de un repartidor                                |
| `sub_orders`           | `sub_orders_order_stall_uidx` (U)                                          | `(order_id, stall_id)`                              | un subpedido por puesto en cada pedido                   |
| `sub_orders`           | `sub_orders_puesto_idx`                                                    | `(stall_id, status, created_at DESC, id DESC)`      | bandeja de pedidos del comerciante por estado            |
| `sub_orders`           | `sub_orders_order_idx`                                                     | `(order_id)`                                        | subpedidos de un pedido                                  |
| `order_items`          | `order_items_sub_order_product_uidx` (U)                                   | `(sub_order_id, product_id)`                        | un producto una vez por subpedido                        |
| `order_items`          | `order_items_product_idx`                                                  | `(product_id)`                                      | pedidos que contienen un producto                        |
| `stock_movements`      | `stock_movements_product_idx`                                              | `(product_id, created_at DESC)`                     | historial de stock de un producto                        |
| `stock_movements`      | `stock_movements_sub_order_idx`                                            | `(sub_order_id)`                                    | movimientos de un subpedido                              |
| `payments`             | `payments_mp_payment_uidx` (U)                                             | `(mp_payment_id)`                                   | idempotencia del webhook de Mercado Pago                 |
| `payments`             | `payments_un_aplicado_uidx` (U)                                            | `(order_id)` parcial: `APLICADO`                    | un solo pago aplicado por pedido (no se cobra dos veces) |
| `payments`             | `payments_order_idx`                                                       | `(order_id)`                                        | pagos de un pedido                                       |
| `refunds`              | `refunds_idempotency_uidx` (U)                                             | `(idempotency_key)`                                 | reembolso idempotente                                    |
| `refunds`              | `refunds_subpedido_uidx` / `refunds_envio_uidx` / `refunds_total_uidx` (U) | parciales por `type`                                | un reembolso de cada tipo por subpedido/pedido           |
| `refunds`              | `refunds_estado_idx`                                                       | `(status, created_at)`                              | cola de reintentos del admin                             |
| `refunds`              | `refunds_order_idx`                                                        | `(order_id)`                                        | reembolsos de un pedido                                  |
| `webhook_events`       | `webhook_events_request_uidx` (U)                                          | `(request_id)`                                      | deduplicar notificaciones                                |
| `webhook_events`       | `webhook_events_received_idx`                                              | `(received_at)`                                     | purga de eventos de más de 30 días                       |
| `settlements`          | `settlements_sub_order_uidx` (U)                                           | `(sub_order_id)`                                    | una liquidación por subpedido                            |
| `settlements`          | `settlements_fecha_idx` / `settlements_order_idx`                          | `(created_at)` / `(order_id)`                       | reportes del admin                                       |

### Trabajo futuro (no implementado)

| Mejora                               | Cuándo tiene sentido                                                                                                                                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Réplicas de lectura**              | Si las lecturas del catálogo (hoy ya amortiguadas por Redis) saturan la base. Las lecturas públicas irían a la réplica y las escrituras y el stock, siempre al primario (el stock exige lectura consistente). Requiere plan de pago de Supabase. |
| **Particionado**                     | Tablas que solo crecen: `audit_log`, `stock_movements`, `webhook_events`, `orders`/`order_items` por mes (`created_at`). No hace falta con el volumen del piloto; `webhook_events` ya se purga a 30 días.                                        |
| **Pooler en modo transacción**       | Si el número de instancias agota las conexiones del Session pooler; exige revisar el uso de _prepared statements_.                                                                                                                               |
| **`pg_stat_statements` + `EXPLAIN`** | Antes de añadir índices nuevos: medir con la carga de `tests/load` sobre el volumen de la semilla (`--volumen`: ~5 000 productos).                                                                                                               |

## 4. Cómo se comprueba

| Qué                         | Cómo                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| Rendimiento del catálogo    | `pnpm load:catalogo` (100 VUs, local) — [`tests/load/README.md`](../tests/load/README.md)    |
| Efecto de la caché          | `pnpm load:catalogo:con-cache` y `:sin-cache`, `pnpm load:comparar` — [`cache.md`](cache.md) |
| Corrección con concurrencia | `pnpm test:infra:up` y `pnpm test:e2e` (RB-03)                                               |
| Producción                  | Solo `pnpm load:smoke:prod` (≤ 3 VUs, 30 s) y el smoke del pipeline ([`cicd.md`](cicd.md))   |
