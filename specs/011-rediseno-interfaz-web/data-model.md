# Modelo de datos: spec 011

Todo el cambio de esquema va en **una migración**, `supabase/migrations/<timestamp>_rediseno_interfaz.sql`: las columnas e
índices los genera `pnpm --filter api db:generate` (ADR-006) y las funciones, el backfill y el CHECK de auditoría se
añaden a mano en el mismo archivo (como las migraciones de las specs 008 y 009). Se aplica con `supabase db push`.

## Tablas y columnas nuevas

### `orders` (módulo orders) — B1

| Columna | Tipo            | Reglas                                                                                             |
| ------- | --------------- | -------------------------------------------------------------------------------------------------- |
| `code`  | `text NOT NULL` | `UNIQUE` (`orders_code_uidx`); CHECK `orders_code_formato`: `code ~ '^AYM-[2-9A-HJKMNP-TV-Z]{6}$'` |

Alfabeto: `2-9` y `A-Z` sin `I L O U` → 30 símbolos (sin 0/O/1/I/L). Backfill por `created_at, id`.

### `categories` (módulo catalog) — B2

| Columna      | Tipo                           | Reglas                                                                       |
| ------------ | ------------------------------ | ---------------------------------------------------------------------------- |
| `slug`       | `text NOT NULL`                | `UNIQUE`; CHECK `^[a-z0-9]+(-[a-z0-9]+)*$`, 2–60 caracteres                  |
| `image_url`  | `text NULL`                    | ruta `/images/categorias/…` o URL `https`; CHECK de longitud ≤ 300           |
| `sort_order` | `integer NOT NULL DEFAULT 100` | CHECK `between 0 and 9999`; índice `categories_orden_idx (sort_order, name)` |

Migración de datos: nombres a "Mayúscula inicial" (`upper(left(n,1)) || lower(substr(n,2))`); slug = `normalizar_busqueda(name)` con
no alfanuméricos → `-`; semilla `image_url = '/images/categorias/' || slug || '.jpg'`; `sort_order` = 10, 20, 30… por nombre.

### `stalls` / `stores` (módulo market) — B3

**Sin cambios de esquema.** El nombre comercial es `stores.name` (2–60, NOT NULL, ya existente). La vista `v_puestos_publicos` ya expone `name` y
`sector_name`; no se recrea.

### `sub_orders` (módulo orders) — B3 (sector) y B6

| Columna             | Tipo               | Significado                                                                                    |
| ------------------- | ------------------ | ---------------------------------------------------------------------------------------------- |
| `stall_sector_name` | `text NULL`        | copia del sector al crear el pedido; `stall_name` (ya existente) sigue guardando `stores.name` |
| `accepted_at`       | `timestamptz NULL` | PENDIENTE → ACEPTADO (NULL si pasó directo a LISTO)                                            |
| `ready_at`          | `timestamptz NULL` | → LISTO                                                                                        |
| `picked_up_at`      | `timestamptz NULL` | → RECOGIDO                                                                                     |
| `delivered_at`      | `timestamptz NULL` | → ENTREGADO                                                                                    |

CHECK de coherencia: `ready_at is null or accepted_at is null or accepted_at <= ready_at`, y análogos para los pasos siguientes.
"Pagado" no necesita columna: usa `orders.paid_at`.

## Funciones SQL (todas `SECURITY DEFINER`, `search_path = public, pg_temp`, como las actuales)

| Función                                               | Cambio                                                                                                                                                                                                                                                                                              | Concurrencia           |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `subtotal_linea(precio int, qty numeric)`             | **Nueva**, `IMMUTABLE`: `greatest(1, round(precio * qty))::int`. Única fórmula de subtotal                                                                                                                                                                                                          | —                      |
| `generar_codigo_pedido()`                             | **Nueva**: 6 símbolos con `gen_random_bytes` + alfabeto de 30                                                                                                                                                                                                                                       | —                      |
| `cotizar_pedido(p_items jsonb, p_envio_cents bigint)` | **Nueva**, `STABLE`: valida (mismas reglas y errores que `crear_pedido`), agrupa por puesto y devuelve `{puestos:[{stall, itemCount, subtotalCents}], shippingCents, totalCents}`. **Sin bloqueos ni escritura**                                                                                    | ninguna: es lectura    |
| `crear_pedido(…)`                                     | Reemplazo completo de la v3 (spec 009): usa `subtotal_linea`; inserta `orders.code` con reintento ante `unique_violation` (máx. 5); copia `stall_sector_name`; añade `codigo` a los `details` de `PEDIDO_CREADO`. **Mantiene** `pg_advisory_xact_lock`, `FOR UPDATE` de productos por id y el resto | igual que hoy          |
| `cambiar_estado_subpedido(…)`                         | Reemplazo completo de la v3: fija `accepted_at` / `ready_at` con `now()` en ACEPTAR / MARCAR_LISTO                                                                                                                                                                                                  | `FOR UPDATE` existente |
| `recoger_subpedido(…)`                                | Reemplazo completo: fija `picked_up_at`                                                                                                                                                                                                                                                             | `FOR UPDATE` existente |
| `entregar_pedido(…)`                                  | Reemplazo completo: fija `delivered_at` en los subpedidos que pasan a ENTREGADO                                                                                                                                                                                                                     | `FOR UPDATE` existente |

Regla de implementación: cada reemplazo parte del cuerpo vigente en `20261129232804_repartidor_entrega.sql` y **solo** añade las líneas
de esta tabla. Cualquier otra diferencia se considera un defecto (las suites `pedidos-*`, `pagos-*`, `entrega-*` lo detectan).

## Auditoría (`audit_log_action_valida`) — pasa de 70 a 71 acciones

Se redefine el CHECK completo (las 70 actuales, en el mismo orden, más):

1. `CATEGORIA_EDITADA` — entidad `CATEGORIA`, detalles `{ campos: ['imagen' | 'orden' | 'slug'], … }`.

`PEDIDO_CREADO` existente suma `codigo` en sus detalles. Las pruebas que cuentan acciones (`auditoria.e2e-spec.ts`, `esquema`) se actualizan a 71.

## Backfill (en la misma migración, en este orden)

1. `categories`: normalizar nombres → slug → `image_url` → `sort_order` → `NOT NULL`/`UNIQUE`.
2. `orders.code`: añadir nullable → generar para cada fila (reintento por colisión) → `NOT NULL` + `UNIQUE` + CHECK.
3. `sub_orders`: copiar `stall_sector_name` desde `v_puestos_publicos.sector_name` por `stall_id`.
4. Tiempos: `UPDATE sub_orders SET accepted_at = a.t …` desde `audit_log` (`SUBPEDIDO_ACEPTADO`, `SUBPEDIDO_LISTO`, `SUBPEDIDO_RECOGIDO`,
   `SUBPEDIDO_ENTREGADO` por `entity_id` = id del subpedido; `PEDIDO_ENTREGADO` por id del pedido para sus subpedidos ENTREGADO),
   `MIN(occurred_at)`; sin evento → NULL.

La migración es idempotente por pasos (`IF NOT EXISTS`/`WHERE … IS NULL`) para poder reintentarla en la BD local.

## Claves de Redis nuevas

`cat:total:<puesto|*>:<categoriaId|*>:<q normalizado>` → entero, TTL 60 s, indexada en `cat:keys` (se invalida con el resto del catálogo).

## Entidades de la API (DTO en `packages/shared`)

```text
Pedido           + code
SubpedidoVista   + stall: { stallId, code, name, sectorName|null }
                 + times: { acceptedAt|null, readyAt|null, pickedUpAt|null, deliveredAt|null }
Categoria        + slug, imageUrl|null, order
CategoriaPublica + slug, imageUrl|null          (listado ordenado por `order`)
TiendaResumen    + sectorName|null          (`name` = nombre comercial = stores.name)
PaginaProductos  = { items, nextCursor, total }   (`total` es nuevo y aditivo)
CursorProductos  = { o: orden, v: valor, i: id }  (el antiguo { n, i } vale con orden=nombre)
Cotizacion       = { stalls: [{ stall: TiendaResumen, itemCount, subtotalCents }],
                     itemCount, shippingCents, subtotalCents, totalCents }
EstadoVisible    = { label, tone: 'aviso'|'exito'|'peligro'|'neutro'|'info', terminal: boolean }
```

## `estadoVisible`: matriz (la prueba la recorre completa)

Entrada: **de un subpedido** su estado (`PENDIENTE`, `ACEPTADO`, `LISTO`, `RECOGIDO`, `ENTREGADO`, `CANCELADO`, `RECHAZADO`) y el `estado_pago`
del pedido; **de un pedido** el estado derivado de `derivarEstadoPedido` (`PENDIENTE`, `EN_PROCESO`, `LISTO`, `ENTREGADO`, `CANCELADO`), el
`estado_pago` y la lista de estados de sus subpedidos. `EN_CAMINO` **no existe como estado guardado ni derivado hoy**: `estadoVisible` lo
calcula para el pedido cuando algún subpedido vigente está `RECOGIDO` y no todos `ENTREGADO` (sin tocar `derivarEstadoPedido`).
Reglas de precedencia, de mayor a menor:

| Prioridad | Condición                                                                                         | Etiqueta                | Tono    | Terminal                 |
| --------- | ------------------------------------------------------------------------------------------------- | ----------------------- | ------- | ------------------------ |
| 1         | pago `REEMBOLSADO`                                                                                | Reembolsado             | neutro  | sí                       |
| 2         | pago `EXPIRADO`                                                                                   | Venció sin pagar        | neutro  | sí                       |
| 3         | pago `RECHAZADO_PAGO`                                                                             | Pago rechazado          | peligro | no (se puede reintentar) |
| 4         | pago `PENDIENTE_PAGO`                                                                             | Falta pagar             | aviso   | no                       |
| 5         | estado `CANCELADO`                                                                                | Cancelado               | neutro  | sí                       |
| 6         | estado `RECHAZADO` (subpedido)                                                                    | Rechazado por el puesto | peligro | sí                       |
| 7         | estado `ENTREGADO`                                                                                | Entregado               | exito   | sí                       |
| 8         | subpedido `RECOGIDO`, o pedido con algún subpedido vigente `RECOGIDO` sin estar todos `ENTREGADO` | En camino               | info    | no                       |
| 9         | estado `LISTO`                                                                                    | Listo para recoger      | info    | no                       |
| 10        | estado `ACEPTADO` / `EN_PROCESO`, o `PENDIENTE` con pago `PAGADO`/`REEMBOLSADO_PARCIAL`           | Pagado · en preparación | info    | no                       |
| 11        | `PENDIENTE` con pago `NO_APLICA`                                                                  | En preparación          | info    | no                       |

`REEMBOLSADO_PARCIAL` añade el sufijo " · reembolso parcial" a la etiqueta resultante cuando el estado no es terminal. La combinación
imposible (p. ej. `ENTREGADO` con `PENDIENTE_PAGO`) cae en una etiqueta neutra "Estado no disponible" y la prueba verifica que **no lanza**.

## Transiciones de estado

Sin cambios: ninguna transición nueva, ninguna regla nueva. B6 solo guarda cuándo ocurrió cada una.
