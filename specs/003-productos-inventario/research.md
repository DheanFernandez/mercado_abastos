# Investigación (fase 0): Productos, categorías, imágenes e inventario básico

No quedan marcadores `NEEDS CLARIFICATION`. Cada punto registra la decisión, el motivo y lo descartado.

## R1. Módulo `catalog` único; `inventory` se difiere

- **Decisión:** `catalog` contiene categorías, productos, imágenes y el ajuste de stock del producto.
- **Motivo:** el usuario fijó el stock como columna del producto; un módulo `inventory` sin tabla propia no
  podría tocar `products` (principio II). La 006 introduce el descuento atómico (RB-03) y decidirá si
  extrae un puerto de inventario sobre esa columna.
- **Descartado:** `inventory` con `product_stock` 1:1 (más tablas y uniones sin beneficio ahora).

## R2. RB-01 en productos e imágenes

- **Decisión:** rutas anidadas `/me/stalls/{stallId}/products/{productId}/…`. Cada caso de uso llama
  primero a `AccesoPuestos.exigirPropio(stallId, actor, ctx, tx)` (con `tx` en escrituras → `FOR UPDATE` del
  puesto) y después consulta el producto con `WHERE id = :p AND stall_id = :stallId`. Producto ausente o de
  otro puesto → 404 `NO_ENCONTRADO` idéntico (FR-023).
- **Orden de validaciones:** cuerpo (400, `ZodValidationPipe`) → rol (403, `RolesGuard`) → propiedad (403,
  `AccesoPuestos`) → estado del puesto (409) → existencia del producto (404). La validación del cuerpo
  precede a la propiedad como en la 002 (FR-024), porque el pipe corre antes del caso de uso.
- **Puesto operable (FR-010):** tras `exigirPropio`, `puesto.estado !== 'ACTIVO'` → 409
  `OPERACION_NO_PERMITIDA` con `details.regla = 'PUESTO_NO_ACTIVO'`. Las lecturas no lo exigen. La cuenta
  del comerciante ya está garantizada ACTIVA por el guard de sesión de la 001 (una cuenta suspendida o
  pendiente no tiene sesión válida); una prueba lo fija.
- **Descartado:** ruta plana `/products/{id}` que deduzca el puesto del producto (más difícil de hacer
  indistinguible; revelaría existencia).

## R3. Subida de imágenes sin tabla de subidas pendientes

- **Decisión:** la API genera la ruta, no el cliente:
  - producto: `puestos/{puestoId}/productos/{productoId}/{uuid}.{ext}`
  - tienda: `puestos/{puestoId}/tienda/{uuid}.{ext}`

  Paso 1, `upload-url`: valida cuerpo (tipo JPG/PNG/WebP, tamaño ≤ 2 097 152 B), propiedad, puesto ACTIVO,
  producto del puesto y cuota (< 3); firma la subida de esa ruta. Paso 2, confirmación `{ path }`: valida
  con una expresión regular estricta que la ruta tiene exactamente la forma esperada **para ese puesto y ese
  producto/tienda** (los UUID deben coincidir con los de la URL), pide `info(path)` al almacenamiento y
  comprueba tipo y tamaño reales; con producto bloqueado `FOR UPDATE` cuenta imágenes (< 3) e inserta con
  `UNIQUE(path)`.
- **Efectos de un fallo:** objeto inexistente → 400 `VALIDACION` (campo `path`); tipo o tamaño reales
  inválidos → se borra el objeto y 400; ruta ajena o mal formada → 400 (la ruta de otro puesto no es un
  recurso, es un valor del cuerpo; la propiedad del puesto de la URL ya se comprobó); confirmación repetida →
  200 con la imagen existente (idempotente por `UNIQUE(path)`).
- **Por qué sin tabla:** la ruta codifica lo que habría que recordar; el peor caso (un comerciante confirma
  un objeto que él mismo subió con un permiso anterior) es válido. Los objetos nunca confirmados son
  huérfanos inofensivos (supuesto de la spec).
- **Descartado:** tabla `image_uploads` con vencimiento (estado extra sin beneficio de seguridad) y firma
  HMAC de la ruta (equivalente a la validación de prefijo).

## R4. Puerto de almacenamiento y dobles

- **Decisión:** puerto `AlmacenImagenes { firmarSubida(ruta), info(ruta), borrar(ruta), urlPublica(ruta) }`
  en `common/storage`. Adaptador Supabase con `@supabase/storage-js` y la clave de servicio; selección por
  variable `ALMACEN_IMAGENES=supabase|memoria` (obligatoria `supabase` en producción, validada en el esquema
  de entorno). El doble en memoria registra las rutas firmadas y expone `simularSubida(ruta, tipo, bytes)`
  para las pruebas.
- **Subida del navegador:** `PUT` con `FormData` a la URL firmada (forma de `uploadToSignedUrl`). El
  adaptador devuelve `{ uploadUrl, token, path, publicUrl }`. La caducidad la fija Supabase (la URL firmada
  de subida dura 2 h y solo admite crear: `upsert=false`, por lo que un segundo `PUT` a la misma ruta
  falla).
- **e2e de navegador:** Playwright intercepta el `PUT` a la URL de subida del doble y responde 200;
  el doble marca el objeto existente al firmar (modo e2e). La subida real a Supabase se verifica a mano al
  cierre (quickstart §5).
- **Fallos:** cualquier error del adaptador en subida/confirmación → 503 `SERVICIO_NO_DISPONIBLE`; en
  borrado → se registra y se continúa (FR-018).
- **Riesgo:** la forma exacta de la subida firmada debe confirmarse contra Supabase real en la primera
  fase de imágenes; el puerto aísla el cambio.

## R5. Invariantes en PostgreSQL

- Precio `integer CHECK (price_cents > 0 AND price_cents <= 9999999)`.
- Stock `numeric(10,3) NOT NULL DEFAULT 0 CHECK (stock >= 0)`; `POR_UNIDAD ⇒ stock = trunc(stock)`.
- `sale_mode` y `status` con `CHECK … IN (…)`.
- Unicidad nombre + presentación por puesto: `UNIQUE (stall_id, lower(name), lower(presentation))`.
- Imágenes: `position smallint CHECK (position BETWEEN 1 AND 3)`, `UNIQUE (product_id, position)` (máximo
  3 en la base) y `UNIQUE (product_id) WHERE is_primary` (una principal como máximo); "al menos una
  principal" lo garantiza el caso de uso bajo el bloqueo del producto.
- `path` con `CHECK` de formato y `UNIQUE`.
- **Orden de bloqueos:** puesto → producto (siempre en ese orden; la categoría no se bloquea).
- **Categoría inactiva (FR-003):** se comprueba en el caso de uso al crear o al cambiar de categoría. Una
  desactivación concurrente puede dejar pasar una asignación recién validada; el efecto (un producto en una
  categoría inactiva) es el mismo estado que el caso permitido de productos existentes, por lo que no se
  bloquea la categoría.

## R6. Ajuste de stock

- **Decisión:** `PUT …/stock { stock, reason }` dentro de una transacción: `exigirPropio` con `tx`,
  bloqueo del producto, validación de dominio (`POR_UNIDAD` ⇒ entero; rango), `UPDATE` y auditoría
  `STOCK_AJUSTADO { anterior, nuevo, motivo }` en la misma transacción. Igual al actual → 200 sin cambios.
- **Cantidades como texto decimal** en la API (`"8.500"`) para no perder precisión; el dominio las normaliza a
  3 decimales con aritmética entera (milésimas) y compara sin `number` flotante.
- **Concurrencia:** el bloqueo serializa; la prueba lanza dos ajustes y exige la cadena anterior→nuevo (SC-010).

## R7. Auditoría

- **Acciones nuevas (11):** `CATEGORIA_CREADA`, `CATEGORIA_RENOMBRADA`, `CATEGORIA_ACTIVADA`,
  `CATEGORIA_DESACTIVADA`, `PRODUCTO_CREADO`, `PRODUCTO_ACTUALIZADO`, `PRODUCTO_DESACTIVADO`,
  `PRODUCTO_ACTIVADO`, `STOCK_AJUSTADO`, `IMAGEN_SUBIDA`, `IMAGEN_QUITADA`. Total del `CHECK`: 29 + 11 = 40.
- **Cambiar la imagen principal** se audita como `PRODUCTO_ACTUALIZADO` con `cambios.imagenPrincipal`.
- **Entidades:** `CATEGORIA`, `PRODUCTO` y `TIENDA` (`entidad_tipo` es texto libre, sin `CHECK`);
  `AuditoriaMercado` se generaliza a `AuditoriaCatalogo` en `catalog` sin tocar la de `market`.
- **Detalles estrictos** (`DETALLES_POR_ACCION` exige una entrada por acción): sin rutas firmadas ni
  tokens (FR-027); `IMAGEN_*` llevan `puestoId`, `productoId?` y `ruta` pública relativa.
- **`ACCESO_DENEGADO`** con `entidad PUESTO` y `causa PUESTO_AJENO`, igual que la 002, vía `AccesoPuestos`.

## R8. Migración y Storage

- **Migración aditiva:** `categories`, `products`, `product_images`; `DROP CONSTRAINT` + `ADD CONSTRAINT`
  del `CHECK audit_log_action_valida` con las 40 acciones; RLS activado sin políticas en las tablas nuevas.
  `stores.image_path` ya existe (spec 002), no se toca.
- **Generación:** `pnpm --filter api db:generate` produce tablas y FK; el `DROP/ADD` del `CHECK` y el
  bloque de Storage se añaden a mano en el mismo archivo, como en la 002 (ADR-006).
- **Storage en la misma migración, protegido:** las BD locales de Docker no tienen esquema `storage`.
  El bloque va dentro de `DO $$ … IF to_regclass('storage.buckets') IS NOT NULL THEN … END IF $$`:
  - `INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)` con
    `'mercado-imagenes'`, `true`, `2097152` y `{image/jpeg,image/png,image/webp}`, `ON CONFLICT (id) DO
    UPDATE` para los mismos valores (idempotente).
  - **Sin políticas** de INSERT/UPDATE/DELETE/SELECT sobre `storage.objects` para `anon` ni
    `authenticated`: un bucket público se sirve por URL pública sin política, y sin política de SELECT no
    se puede listar ni leer por la API autenticada. La escritura solo ocurre con la clave de servicio de la
    API (que omite RLS) o con la URL firmada de un solo objeto. Se documenta con `COMMENT`.
- **Descartado:** crear el bucket a mano en el panel (viola "nada de cambios manuales", principio IV).

## R9. Errores

Ningún código nuevo. Mapeo: cuerpo, ruta o archivo inválido → `VALIDACION`; nombre duplicado (categoría o
producto) → `NOMBRE_EN_USO` 409; puesto no ACTIVO, límite de imágenes, categoría inactiva, cambio del
modo de venta → `OPERACION_NO_PERMITIDA` 409 con `details.regla`; producto, categoría o imagen ausentes →
`NO_ENCONTRADO` 404; Storage caído → `SERVICIO_NO_DISPONIBLE` 503; rol/propiedad → `ACCESO_DENEGADO` 403.

## R10. Web

- **Compresión:** `lib/imagenes/comprimir.ts` decodifica con `createImageBitmap`, escala a lado máximo
  1280 px en `canvas` y exporta WebP (calidad 0,8; si el resultado supera 2 MB, baja la calidad hasta 0,5 y
  avisa si aún excede). Si el navegador no exporta WebP se envía JPEG reducido.
- **Pantallas:** `/mi-puesto/[id]/productos` (lista con filtros, miniaturas y marcador genérico),
  `/productos/nuevo`, `/productos/[productId]` (datos, imágenes, stock y activar/desactivar) y
  `/admin/categorias`; imagen de tienda en la pantalla de tienda existente. Se lee la guía de Next 16 de
  `node_modules/next/dist/docs/` antes de tocar `apps/web` (CLAUDE.md).

## R11. Datos de prueba

La semilla local (`seed-catalogo`, solo BD local) crea categorías Frutas, Verduras, Tubérculos y
Abarrotes y productos en FRU-01 y FRU-02 ("Plátano de seda" por kilo, "Limón sutil" por kilo, "Papaya" por
kilo, "Palta fuerte" por unidad, "Piña golden" por unidad). En producción los datos se crean desde las
pantallas; la migración no inserta datos.

## R12. Plan de 30 días

Esta spec fusiona 003 y 004; se actualiza `docs/00-ficha-maestra/plan-30-dias.md` en el cierre, no ahora.
