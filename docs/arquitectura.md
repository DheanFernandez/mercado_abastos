# Arquitectura de AyacuchoMarket

Resumen visual de la arquitectura **tal como está implementada** (leída del código en `apps/`, `packages/` y
`supabase/migrations/`). Las decisiones largas están en los [ADR](arquitectura/adr/) y la visión de diseño original en
[`arquitectura/README.md`](arquitectura/README.md); donde difieran, este documento describe lo que existe hoy y la
sección 6 lista lo que quedó fuera de la V1.

Los diagramas son Mermaid y se ven directamente en GitHub.

## 1. C4 nivel 1: contexto

```mermaid
flowchart TB
    cli["Cliente<br/>compra a varios puestos con un solo carrito"]
    com["Comerciante<br/>gestiona su puesto, productos y subpedidos"]
    rep["Repartidor<br/>toma pedidos, compra en los puestos y entrega"]
    adm["Administrador<br/>organiza el mercado y supervisa"]

    sys["AyacuchoMarket<br/>marketplace multivendedor del mercado de abastos"]

    mp["Mercado Pago<br/>cobro (Checkout Pro, sandbox) y reembolsos"]
    gem["Google Gemini<br/>asistente de compras (opcional)"]
    brevo["Brevo<br/>correo transaccional"]

    cli --> sys
    com --> sys
    rep --> sys
    adm --> sys
    sys -->|crea preferencia, consulta pagos, reembolsa| mp
    mp -->|webhook de pago| sys
    sys -->|sugiere productos| gem
    sys -->|activación y recuperación| brevo
```

## 2. C4 nivel 2: contenedores

```mermaid
flowchart TB
    user["Navegador / PWA<br/>(cliente, comerciante, repartidor, admin)"]

    cf["Cloudflare<br/>registro del dominio y DNS (solo DNS, sin proxy)"]

    subgraph vercel["Vercel"]
        web["apps/web<br/>Next.js 16 · React 19 · Tailwind 4<br/>src/proxy.ts reenvía /api/* a la API"]
    end

    subgraph render["Render (plan gratuito, Virginia)"]
        api["apps/api<br/>NestJS 12 · monolito modular<br/>REST /api/v1 · worker BullMQ de correo en el mismo proceso"]
    end

    subgraph supabase["Supabase"]
        pg[("PostgreSQL<br/>fuente de verdad · funciones SQL · pg_cron")]
        st["Storage<br/>imágenes de productos y tiendas"]
    end

    up[("Upstash Redis<br/>caché del catálogo · rate limiting · colas BullMQ")]
    mp["Mercado Pago"]
    gem["Gemini API"]
    brevo["Brevo"]

    user -->|HTTPS www.ayacuchomarket.com| web
    cf -.->|DNS| web
    cf -.->|DNS api.ayacuchomarket.com| api
    web -->|"/api/* mismo origen + x-origin-secret"| api
    api --> pg
    api --> up
    api --> st
    user -.->|"sube imágenes con URL firmada"| st
    api -->|SDK mercadopago| mp
    mp -->|"POST /api/v1/payments/webhook"| api
    api --> gem
    api --> brevo
```

Notas verificables en el repositorio:

- El navegador solo habla con el origen de la web; `apps/web/src/proxy.ts` reescribe `/api/*` hacia `API_ORIGIN` y añade
  `x-origin-secret` para que la API confíe en la IP real (`x-real-ip`). Así la cookie de refresh es del mismo sitio
  (ADR-008).
- Cloudflare **no** hace de proxy ni de CDN: sus registros están en «Solo DNS» ([`dominio-dns-cdn.md`](dominio-dns-cdn.md)).
  El CDN de la web es el de Vercel; la API no tiene CDN.
- La expiración de pedidos no pagados corre en **pg_cron** dentro de Supabase (migración `pago_cron`), no en BullMQ.
  BullMQ se usa para la cola de correo (`email`).
- Despliegue: GitHub Actions ejecuta CI y, solo en `main`, dispara el Deploy Hook de Render y un smoke check
  ([`cicd.md`](cicd.md)). Vercel despliega por su integración con GitHub.

## 3. C4 nivel 3: módulos de `apps/api/src/modules`

Cada módulo sigue `domain / application / infrastructure / presentation` (ADR-002). Las flechas son importaciones
reales entre módulos (`imports` de cada `*.module.ts`); `inventory`, `notifications` y `audit` no importan a otros.

```mermaid
flowchart LR
    subgraph presentacion["Entrada HTTP"]
        direction TB
        ctl["Controladores REST<br/>21 con 88 rutas (86 en /api/v1 + 2 de /health)"]
    end

    auth["auth<br/>usuarios, sesiones, roles, recuperación"]
    market["market<br/>sectores, puestos, tiendas, asignaciones"]
    catalog["catalog<br/>categorías, productos, imágenes, marketplace público"]
    orders["orders<br/>pedidos, subpedidos, repartidor, PIN, resumen admin"]
    payments["payments<br/>preferencia MP, webhook, expiración, reembolsos"]
    inventory["inventory<br/>stock y movimientos (RB-02, RB-03)"]
    dashboard["dashboard<br/>GET /admin/dashboard (solo lectura)"]
    ai["ai<br/>asistente de compras (Gemini)"]
    notif["notifications<br/>cola de correo BullMQ + Brevo"]
    audit["audit<br/>auditoría de solo inserción"]

    ctl --> auth
    auth --> audit
    auth --> notif
    market --> auth
    market --> audit
    catalog --> auth
    catalog --> audit
    catalog --> market
    orders --> auth
    orders --> market
    orders --> payments
    payments --> auth
    payments --> audit
    dashboard --> auth
    ai --> auth
```

Excepciones aprobadas a «un módulo no toca tablas de otro» (CLAUDE.md): las funciones SQL de `orders` que son frontera
atómica del stock y de la entrega (`crear_pedido`, `cambiar_estado_subpedido`, `tomar_pedido`, `recoger_subpedido`,
`entregar_pedido`, `liberar_pedido`, `desbloquear_entrega`). `inventory` no tiene controladores: lo usan esas funciones.
`dashboard` solo lee. Otros directorios de `src/`: `common/` (errores, redacción de secretos, caché pública),
`config/` (validación de variables al arrancar), `database/` (Drizzle), `redis/` y `health/`.

## 4. Modelo entidad-relación

Fuente: esquema Drizzle de cada módulo y las 7 migraciones de `supabase/migrations/` (22 tablas). Se muestran las
columnas clave; las 22 tablas tienen RLS activado (sin políticas para el cliente: solo accede la API).

```mermaid
erDiagram
    users ||--o{ auth_sessions : "tiene"
    auth_sessions ||--o{ auth_refresh_tokens : "rota"
    users ||--o{ auth_one_time_tokens : "activación / recuperación"
    users ||--o{ account_status_log : "suspensión / reactivación"

    sectors ||--o{ stalls : "agrupa"
    users |o--o{ stalls : "comerciante (merchant_id)"
    stalls ||--|| stores : "tienda virtual"
    stalls ||--o{ stall_assignments : "historial"
    stalls ||--o{ stall_status_log : "historial"

    categories ||--o{ products : "clasifica"
    stalls ||--o{ products : "vende"
    products ||--o{ product_images : "hasta 3"
    products ||--o{ stock_movements : "DESCUENTO / DEVOLUCION"

    users ||--o{ orders : "cliente (customer_id)"
    users |o--o{ orders : "repartidor (courier_id)"
    orders ||--|{ sub_orders : "uno por puesto"
    stalls ||--o{ sub_orders : "recibe"
    sub_orders ||--|{ order_items : "líneas"
    products ||--o{ order_items : "copia de precio y nombre"
    sub_orders ||--o{ stock_movements : "origen"
    sub_orders ||--o| settlements : "liquidación al recoger"

    orders ||--o{ payments : "pagos de MP"
    orders ||--o{ refunds : "reembolsos"
    payments ||--o{ refunds : "sobre un pago"

    users {
        uuid id PK
        text email UK
        text name
        text phone
        enum role "CLIENTE COMERCIANTE REPARTIDOR ADMIN"
        enum status "PENDIENTE ACTIVA SUSPENDIDA"
        text password_hash "argon2id"
    }
    stalls {
        uuid id PK
        text code UK
        uuid sector_id FK
        text number
        text status "ACTIVO INACTIVO SUSPENDIDO"
        uuid merchant_id FK
    }
    stores {
        uuid stall_id PK
        text name
        jsonb hours
        bool is_open
        text image_path
    }
    products {
        uuid id PK
        uuid stall_id FK
        uuid category_id FK
        text name
        text sale_mode "UNIDAD o KILO"
        int price_cents
        numeric stock "3 decimales"
        text status "ACTIVO INACTIVO"
    }
    orders {
        uuid id PK
        uuid customer_id FK
        uuid courier_id FK
        bigint total_cents
        bigint shipping_cents
        text payment_status "PENDIENTE_PAGO PAGADO EXPIRADO ..."
        char delivery_pin "4 dígitos"
        uuid idempotency_key "UK con customer_id"
        text mp_preference_id
    }
    sub_orders {
        uuid id PK
        uuid order_id FK
        uuid stall_id FK
        text status "PENDIENTE ACEPTADO LISTO RECOGIDO ENTREGADO CANCELADO RECHAZADO"
        bigint subtotal_cents
        bigint settlement_cents
    }
    order_items {
        uuid id PK
        uuid sub_order_id FK
        uuid product_id FK
        numeric quantity
        int unit_price_cents "precio congelado"
    }
    settlements {
        uuid id PK
        uuid sub_order_id FK "UK"
        uuid courier_id FK
        bigint amount_cents
    }
    payments {
        uuid id PK
        uuid order_id FK
        text mp_payment_id UK
        text status
        bigint amount_cents
    }
    refunds {
        uuid id PK
        uuid order_id FK
        uuid sub_order_id FK
        uuid payment_id FK
        text type
        text status "SOLICITADO COMPLETADO FALLIDO"
        text idempotency_key UK
    }
    webhook_events {
        uuid id PK
        text request_id UK "x-request-id"
        text mp_payment_id
    }
    audit_log {
        bigint id PK
        uuid actor_id
        text action
        text entity_type
        jsonb details "solo inserción"
    }
```

`webhook_events` y `audit_log` no tienen claves foráneas por diseño (bandeja de entrada idempotente y bitácora inmutable;
`audit_log` y `stock_movements` tienen disparadores que impiden `UPDATE` y `DELETE`).

## 5. Secuencia del flujo de compra

De punta a punta: carrito → preferencia de Mercado Pago → webhook → subpedidos → vendedor `LISTO` → repartidor
`RECOGIDO`/`ENTREGADO` → liquidación visible en el admin.

```mermaid
sequenceDiagram
    autonumber
    actor C as Cliente
    participant W as Web (Next.js + proxy)
    participant A as API (NestJS)
    participant DB as PostgreSQL
    participant MP as Mercado Pago
    actor V as Comerciante
    actor R as Repartidor
    actor AD as Admin

    C->>W: Arma el carrito (vive en el navegador)
    W->>A: GET /marketplace/products/lookup?ids=… (precio y stock vigentes)
    C->>W: Confirma el pedido
    W->>A: POST /orders (Idempotency-Key)
    A->>DB: crear_pedido(): bloquea productos FOR UPDATE, descuenta stock, un subpedido por puesto
    DB-->>A: pedido en PENDIENTE_PAGO (envío fijo, vence en 30 min)
    C->>W: «Pagar con Mercado Pago»
    W->>A: POST /orders/:id/pagar
    A->>MP: crea UNA preferencia (un ítem por subpedido + envío)
    MP-->>A: init_point
    A->>DB: registrar_preferencia()
    A-->>C: redirige al Checkout Pro (sandbox)
    C->>MP: Paga
    MP->>A: POST /payments/webhook (firma HMAC)
    A->>DB: registrar_evento_webhook() (idempotente por x-request-id)
    A->>MP: consulta el pago (no confía en el cuerpo del webhook)
    A->>DB: registrar_pago() → PAGADO + PIN de 4 dígitos
    C->>W: Vuelve a /pedidos/:id/resultado-pago (puede forzar POST /verificar-pago)

    V->>A: GET /me/sub-orders (solo pedidos pagados)
    V->>A: POST /me/sub-orders/:id/ready (PENDIENTE o ACEPTADO → LISTO)
    A->>DB: cambiar_estado_subpedido()
    Note over V,DB: Si rechaza, se devuelve el stock y se solicita reembolso del subtotal

    R->>A: GET /me/deliveries/available
    R->>A: POST /me/deliveries/:id/take
    A->>DB: tomar_pedido(): FOR UPDATE, máximo 3 activos por repartidor
    R->>A: POST /me/deliveries/:id/sub-orders/:sid/pickup (compra en el puesto, paga fuera del sistema)
    A->>DB: recoger_subpedido(): LISTO → RECOGIDO + fila en settlements
    R->>A: POST /me/deliveries/:id/deliver (PIN que dicta el cliente)
    A->>DB: entregar_pedido(): valida PIN, todo RECOGIDO → ENTREGADO

    AD->>A: GET /admin/summary
    A-->>AD: cobrado, reembolsado, pagado a puestos y ganancia por repartidor
```

Si el pedido no se paga a tiempo, `pg_cron` ejecuta `expirar_pedidos_no_pagados()` cada 5 minutos y el stock vuelve; los
reembolsos fallidos aparecen en `/admin/reembolsos` con reintento manual.

## 6. Decisiones de arquitectura (resumen)

| #   | Decisión                                   | Qué se hizo y por qué                                                                                                                                                                                                                                                                                                                    | Detalle                                                                                                                                                                                                          |
| --- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Monolito modular**                       | Un solo despliegue NestJS con módulos por contexto y arquitectura limpia (`domain` sin NestJS ni BD). Para un equipo pequeño y un piloto evita la complejidad de microservicios y deja los puertos listos para extraer un módulo. Una prueba (`arquitectura.spec.ts`) vigila que `domain/` no importe infraestructura.                   | [ADR-002](arquitectura/adr/ADR-002-monolito-modular-y-arquitectura-limpia.md)                                                                                                                                    |
| 2   | **Redis cache-aside**                      | PostgreSQL es la fuente de verdad y Redis solo acelera. Los GET públicos del catálogo se cachean 60 s con `X-Cache: HIT/MISS`; si Redis cae, se consulta la BD. Se invalida al cambiar el catálogo. Flag `CATALOGO_CACHE=on/off` para medir con y sin caché.                                                                             | [ADR-003](arquitectura/adr/ADR-003-postgresql-fuente-de-verdad-y-redis.md), [`cache.md`](cache.md)                                                                                                               |
| 3   | **`SELECT … FOR UPDATE` en funciones SQL** | Las transiciones críticas (crear pedido, pago, reembolsos, tomar/recoger/entregar) son funciones PL/pgSQL que bloquean filas con `FOR UPDATE` en orden de `id` (sin interbloqueos) y descuentan stock con `UPDATE … WHERE stock >= cantidad`. Resultado: cero sobreventa bajo concurrencia y una sola frontera atómica por operación.    | [ADR-003](arquitectura/adr/ADR-003-postgresql-fuente-de-verdad-y-redis.md), [ADR-009](arquitectura/adr/ADR-009-pasarela-mercado-pago.md), [`escalabilidad.md`](escalabilidad.md#concurrencia-select--for-update) |
| 4   | **Proxy en Next (`proxy.ts`)**             | Todas las llamadas a la API van a `/api/*` del mismo origen y Next las reescribe a Render añadiendo `x-origin-secret`. Evita cookies de terceros (Safari/iOS), elimina CORS con credenciales y permite confiar en la IP real del cliente para los límites por IP.                                                                        | [ADR-008](arquitectura/adr/ADR-008-autenticacion-propia-y-sesiones.md), [`specs/001-auth-usuarios/research.md`](../specs/001-auth-usuarios/research.md)                                                          |
| 5   | **Checkout Pro de Mercado Pago**           | Un solo cobro por pedido a la cuenta de la plataforma (una preferencia con un ítem por puesto + envío), sin split por comerciante. Webhook con firma HMAC e idempotente (`UNIQUE` en `mp_payment_id` y `x-request-id`); se consulta el pago al proveedor en vez de confiar en el cuerpo. Solo sandbox en V1. Integración tras un puerto. | [ADR-009](arquitectura/adr/ADR-009-pasarela-mercado-pago.md)                                                                                                                                                     |
| 6   | **Colas BullMQ**                           | El correo (activación y recuperación) se encola en BullMQ sobre Upstash con 5 intentos y espera exponencial; el worker corre en el mismo proceso de la API. No bloquea la petición ni se pierde si Brevo falla.                                                                                                                          | [ADR-001](arquitectura/adr/ADR-001-stack-tecnologico.md), [`bullmq-correo.queue.ts`](../apps/api/src/modules/notifications/infrastructure/bullmq-correo.queue.ts)                                                |

### Diferencias entre el diseño original y la V1

El diseño original (`arquitectura/README.md`, ficha maestra) preveía más módulos y piezas que **no se construyeron**:
módulos `couriers`, `delivery`, `incidents`, `reports` (sus funciones quedaron repartidas en `orders` y `dashboard`,
specs 009 y 010), WebSocket para estados en tiempo real, Cloudflare como proxy/CDN y colas BullMQ para IA y expiraciones
(la expiración usa `pg_cron`; la IA se llama directo a Gemini). Los límites de esta V1 están en
[`RESUMEN-PARA-INFORME.md`](RESUMEN-PARA-INFORME.md#limitaciones-conocidas-y-trabajo-futuro).
