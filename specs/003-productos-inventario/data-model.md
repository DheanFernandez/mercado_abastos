# Modelo de datos: Productos, categorías, imágenes e inventario básico

Migración **aditiva** `supabase/migrations/<timestamp>_productos_inventario.sql`. Tablas nuevas con RLS
activado y sin políticas (solo la API accede, principio III). Drizzle define el esquema en
`apps/api/src/modules/catalog/infrastructure/schema.ts`.

## `categories`

| Columna                    | Tipo                 | Reglas                                                           |
| -------------------------- | -------------------- | ---------------------------------------------------------------- |
| `id`                       | uuid PK              | `gen_random_uuid()`                                              |
| `name`                     | text NOT NULL        | `CHECK char_length between 2 and 50`; `CHECK name = btrim(name)` |
| `is_active`                | boolean NOT NULL     | default `true`                                                   |
| `created_at`, `updated_at` | timestamptz NOT NULL | default `now()`                                                  |

Índice: `UNIQUE (lower(name))` → `categories_name_uidx`.

## `products`

| Columna                    | Tipo                   | Reglas                                                                                     |
| -------------------------- | ---------------------- | ------------------------------------------------------------------------------------------ |
| `id`                       | uuid PK                | `gen_random_uuid()`                                                                        |
| `stall_id`                 | uuid NOT NULL          | FK → `stalls(id)` ON DELETE RESTRICT                                                       |
| `category_id`              | uuid NOT NULL          | FK → `categories(id)` ON DELETE RESTRICT                                                   |
| `name`                     | text NOT NULL          | `CHECK char_length between 2 and 80`; `CHECK name = btrim(name)`                           |
| `description`              | text                   | `CHECK description is null or char_length <= 500`                                          |
| `sale_mode`                | text NOT NULL          | `CHECK in ('POR_UNIDAD','POR_KILO')`; inmutable (lo exige el caso de uso)                  |
| `presentation`             | text NOT NULL          | `CHECK char_length between 1 and 30`; `CHECK = btrim`                                      |
| `price_cents`              | integer NOT NULL       | `CHECK price_cents > 0 and price_cents <= 9999999`                                         |
| `status`                   | text NOT NULL          | default `'ACTIVO'`; `CHECK in ('ACTIVO','INACTIVO')`                                       |
| `stock`                    | numeric(10,3) NOT NULL | default `0`; `CHECK stock >= 0`; `CHECK sale_mode <> 'POR_UNIDAD' or stock = trunc(stock)` |
| `created_at`, `updated_at` | timestamptz NOT NULL   | default `now()`                                                                            |
| `updated_by`               | uuid                   | FK → `users(id)`                                                                           |

Índices:

- `UNIQUE (stall_id, lower(name), lower(presentation))` → `products_stall_nombre_uidx` (FR-007)
- `(stall_id, status)` → `products_stall_status_idx` (lista del puesto con filtro)
- `(category_id)` → `products_category_idx` (FK)

## `product_images`

| Columna      | Tipo                 | Reglas                                                                                |
| ------------ | -------------------- | ------------------------------------------------------------------------------------- |
| `id`         | uuid PK              | `gen_random_uuid()`                                                                   |
| `product_id` | uuid NOT NULL        | FK → `products(id)` ON DELETE RESTRICT                                                |
| `path`       | text NOT NULL        | `CHECK path ~ '^puestos/<uuid>/productos/<uuid>/<uuid>\.(webp\|jpg\|png)$'`; `UNIQUE` |
| `position`   | smallint NOT NULL    | `CHECK between 1 and 3` (máximo 3 imágenes)                                           |
| `is_primary` | boolean NOT NULL     | default `false`                                                                       |
| `created_at` | timestamptz NOT NULL | default `now()`                                                                       |

Índices: `UNIQUE (product_id, position)`; `UNIQUE (product_id) WHERE is_primary` (una principal como
máximo; "al menos una" la mantiene el caso de uso bajo el bloqueo del producto).

## `stores` (spec 002) — sin cambios

`image_path text` ya existe. Su valor es una ruta `puestos/{puestoId}/tienda/{uuid}.{ext}`; el formato lo
valida el dominio de `market` (sin `CHECK` nuevo para no tocar la tabla existente).

## `audit_log` — ampliación del `CHECK`

`ALTER TABLE audit_log DROP CONSTRAINT audit_log_action_valida` y `ADD CONSTRAINT` con las **40** acciones:
las 29 vigentes de la 002 más `CATEGORIA_CREADA`, `CATEGORIA_RENOMBRADA`, `CATEGORIA_ACTIVADA`,
`CATEGORIA_DESACTIVADA`, `PRODUCTO_CREADO`, `PRODUCTO_ACTUALIZADO`, `PRODUCTO_DESACTIVADO`,
`PRODUCTO_ACTIVADO`, `STOCK_AJUSTADO`, `IMAGEN_SUBIDA`, `IMAGEN_QUITADA`. Los datos existentes cumplen la
nueva lista (es un superconjunto).

## Storage (bloque protegido por `to_regclass('storage.buckets')`)

Bucket `mercado-imagenes`: `public = true`, `file_size_limit = 2097152`,
`allowed_mime_types = {image/jpeg, image/png, image/webp}`. Sin políticas sobre `storage.objects`
para `anon` ni `authenticated` (ver research R8).

## Dominio (TypeScript, `@mercado/shared`)

- `ModoVenta = POR_UNIDAD | POR_KILO`; `EstadoProducto = ACTIVO | INACTIVO`.
- Cantidades en la API como texto decimal con hasta 3 decimales (`"8.500"`); el dominio trabaja en milésimas
  enteras (`bigint`/`number` seguro hasta 9 999 999 999).
- Precio en céntimos entero; la web lo muestra como soles con dos decimales.

## Transiciones

| Entidad   | Transición        | Quién                            | Auditoría                                      |
| --------- | ----------------- | -------------------------------- | ---------------------------------------------- |
| Categoría | activa ⇄ inactiva | admin                            | `CATEGORIA_ACTIVADA` / `CATEGORIA_DESACTIVADA` |
| Producto  | ACTIVO ⇄ INACTIVO | comerciante dueño, puesto ACTIVO | `PRODUCTO_DESACTIVADO` / `PRODUCTO_ACTIVADO`   |

## Relaciones

`stalls 1—N products`, `categories 1—N products`, `products 1—0..3 product_images`, `stalls 1—1 stores`.
`catalog` solo referencia `stalls` por FK y por `AccesoPuestos`; no consulta tablas de `market`.
