# Investigación (fase 0): Marketplace público, carrito multivendedor y pedidos

No quedan marcadores `NEEDS CLARIFICATION`: las decisiones técnicas las fijó el usuario (2026-11-15) y aquí se
concretan. Cada punto registra la decisión, el motivo y lo descartado. Donde un punto **interpreta** o **añade**
algo a lo pedido, lo dice.

## R1. Módulos `orders` e `inventory`; las funciones SQL son la frontera atómica

- **Decisión:** dos módulos nuevos, ambos ya previstos en la constitución (principio II, sin enmienda):
  - `inventory`: dueño de la tabla `stock_movements` y de las dos funciones SQL auxiliares que cambian stock
    (`inventario_descontar`, `inventario_devolver`); en TypeScript, reglas de dominio del movimiento y un servicio de
    lectura de movimientos (lo usan las pruebas y la futura 008+009).
  - `orders`: dueño de `orders`, `sub_orders`, `order_items` y de las funciones `crear_pedido` y
    `cambiar_estado_subpedido`; casos de uso, controladores y dominio (transiciones, estado derivado, subtotales).
  - `catalog` y `market` siguen siendo dueños de sus tablas; ganan **solo lectura pública** (marketplace).
- **Por qué SQL:** RB-03 exige que todos los ítems se descuenten o ninguno, con bloqueo ordenado por id. Hacerlo
  desde TypeScript mantendría la transacción abierta durante varios viajes a la BD y dejaría el orden de
  bloqueo repartido en código. Una función SQL ejecuta todo en una sola llamada, dentro de una única
  transacción, sin viajes intermedios.
- **Excepción acotada al principio II (Complexity Tracking):** `crear_pedido` y `cambiar_estado_subpedido`
  leen y actualizan `products` (catalog), leen `stalls`, `stores` y `users` (market, auth) e insertan en
  `audit_log` (audit). Es la **única** frontera cruzada y está dentro de la BD; el código TypeScript de cada
  módulo sigue sin tocar tablas ajenas (prueba de arquitectura).
- **Descartado:** descuento desde TypeScript con `UPDATE … WHERE stock >= :n` por ítem (más viajes, más tiempo con
  bloqueos, lógica de orden fuera de la BD); extraer el stock a una tabla propia `inventory` (obliga a migrar
  datos de la 003 sin beneficio; el stock sigue siendo la columna `products.stock`).

## R2. "RPC" = llamada directa a la función con la credencial de la API

- **Interpretación:** la API ya habla con PostgreSQL por `postgres.js` (Drizzle) con su cadena de conexión de
  servidor; no usa PostgREST (la BD local de Docker ni lo tiene). Por eso "RPC con service key" se implementa
  como `SELECT crear_pedido(...)` por esa conexión, sin pasar por `/rest/v1/rpc`.
- **Cierre de la puerta de PostgREST:** Supabase expone por RPC las funciones de `public` a `anon` y
  `authenticated`. La migración hace `REVOKE ALL ON FUNCTION … FROM PUBLIC` y, si existen esos roles (bloque
  `DO $$ … IF EXISTS (SELECT 1 FROM pg_roles …)`, igual que el bloque de Storage de la 003), también de `anon` y
  `authenticated`; solo ejecuta el propietario (la conexión de la API) y `service_role`.
- **`SECURITY DEFINER`** con `SET search_path = public, pg_temp` (evita el secuestro de funciones por
  `search_path`). Las tablas tienen RLS activado sin políticas; el propietario las lee y escribe.
- **Comprobación:** prueba de esquema que lee `pg_proc`/`has_function_privilege` (nadie más que el propietario
  puede ejecutar) y verificación temprana contra Supabase real (R15).
- **Descartado:** invocar con `supabase-js` `.rpc()` y la service key (añade un cliente HTTP, otra dependencia y
  un camino que la BD local no soporta; la conexión directa ya es "solo servidor").

## R3. `crear_pedido(p_cliente_id, p_idempotency_key, p_items jsonb, p_ctx jsonb default '{}')`

Se añade un cuarto parámetro opcional `p_ctx` (`{ ip, requestId }`) para que la auditoría escrita desde SQL
conserve la IP y el id de petición; los tres primeros son los pedidos.

Pasos, todos en la transacción de la llamada:

1. **Serializar duplicados:** `pg_advisory_xact_lock(hashtextextended(cliente || clave, 0))`. Dos peticiones con
   la misma clave esperan una a la otra (R5).
2. **Normalizar la entrada:** `p_items` = `[{ "product_id": uuid, "quantity": "0.250" }]`; agrupa por producto
   sumando cantidades (el carrito ya las combina; esto es defensa). 1 a 50 líneas distintas; cantidad > 0.
3. **Idempotencia:** si existe `(cliente, clave)` → comparar `request_hash` (md5 de las líneas ordenadas
   `product_id:cantidad`); igual → devolver ese pedido con `reutilizado = true`; distinto → `RAISE`
   `CLAVE_IDEMPOTENCIA_REUTILIZADA`.
4. **Bloquear:** `SELECT … FROM products WHERE id = ANY(:ids) ORDER BY id FOR UPDATE` (solo `products`; ver R4 y R10
   para el orden global de bloqueos). El `JOIN` a `stalls`, `stores`, `users` y `sectors` es de lectura.
5. **Validar, sin escribir nada todavía**, acumulando todos los fallos:
   - (a) producto inexistente, `status <> 'ACTIVO'`, puesto no `ACTIVO` o cuenta del comerciante no `ACTIVA` →
     `RAISE 'OPERACION_NO_PERMITIDA'` con la lista de productos y `regla = 'PRODUCTO_NO_DISPONIBLE'`;
   - (b) cantidad inválida según `sale_mode` (POR_UNIDAD entero ≥ 1; POR_KILO ≥ 0,25 y múltiplo de 0,25; máximo
     100 por línea) → `RAISE 'VALIDACION'` (defensa en profundidad: la API ya validó con zod);
   - (c) `stock < cantidad` → `RAISE 'STOCK_INSUFICIENTE'` con `[ { productId, nombre, solicitado, disponible } ]`.
   - **Precedencia:** (b) → (a) → (c). Dentro de cada categoría se informan **todos** los afectados.
6. **Escribir** (solo si todo pasó): `orders` (con snapshot del nombre del cliente), un `sub_orders` por puesto
   (snapshot `stall_code`, `stall_name`), `order_items` con snapshot y `subtotal_cents`, y por cada producto
   `inventario_descontar(...)` (que hace `UPDATE products SET stock = stock - :n WHERE id = :id AND stock >= :n` y
   exige exactamente 1 fila afectada; 0 filas → `RAISE`, red de seguridad por si algo se saltara el paso 5, y el
   `CHECK stock >= 0` queda como tercera barrera), movimientos `DESCUENTO` y auditoría (`PEDIDO_CREADO` y un
   `STOCK_DESCONTADO` por producto).
7. **Devolver** `jsonb { order_id, reutilizado }`. La API lee el pedido completo con su repositorio y arma la
   respuesta (un solo formato de DTO para crear y consultar).

- **`RAISE`:** `RAISE EXCEPTION '<CODIGO>' USING ERRCODE = 'P0001', DETAIL = '<json>'`. postgres.js entrega
  `message` (código) y `detail` (JSON); un traductor en `orders/infrastructure` lo convierte en `ErrorDominio`
  (R12). Al lanzar, PostgreSQL revierte todo: "nada se descuenta" no depende de código de limpieza.
- **Orden de bloqueo:** `ORDER BY id FOR UPDATE` toma los bloqueos en orden de `id` en una sola sentencia;
  dos pedidos con los mismos productos en distinto orden nunca se esperan en ciclo. La prueba de deadlock lo
  fuerza (R15).
- **Descartado:** `SELECT … FOR UPDATE SKIP LOCKED` (haría fallar pedidos válidos por contención) y bloquear
  también `stalls` (aumenta el riesgo de ciclos con la 002, que bloquea el puesto antes que el producto).

## R4. `cambiar_estado_subpedido` y devolución de stock

- **Firma:** `cambiar_estado_subpedido(p_subpedido_id uuid, p_actor_id uuid, p_actor_rol text, p_accion text,
p_motivo text, p_ctx jsonb default '{}')`, con `p_accion ∈ {ACEPTAR, RECHAZAR, MARCAR_LISTO, ENTREGAR,
CANCELAR}`. Devuelve `jsonb { subpedido_id, estado, pedido_id }`.
- **Autorización atómica con el bloqueo** (RB-01): el `SELECT … FOR UPDATE` del subpedido incluye el alcance del
  actor: `CLIENTE` → `JOIN orders WHERE orders.customer_id = :actor`; `COMERCIANTE` → `JOIN stalls WHERE
stalls.merchant_id = :actor`. Sin fila → `RAISE 'NO_ENCONTRADO'` (404). Un solo paso: no hay ventana entre
  "comprobar propiedad" y "bloquear".
- **Transiciones** (idénticas al dominio TypeScript; una prueba las compara contra la función, R15):

  | Estado actual | Acción                    | Rol         | Estado nuevo | Stock    |
  | ------------- | ------------------------- | ----------- | ------------ | -------- |
  | PENDIENTE     | `ACEPTAR`                 | COMERCIANTE | ACEPTADO     | -        |
  | PENDIENTE     | `RECHAZAR` (motivo 5–200) | COMERCIANTE | RECHAZADO    | devuelve |
  | PENDIENTE     | `CANCELAR`                | CLIENTE     | CANCELADO    | devuelve |
  | ACEPTADO      | `MARCAR_LISTO`            | COMERCIANTE | LISTO        | -        |
  | LISTO         | `ENTREGAR`                | COMERCIANTE | ENTREGADO    | -        |

  Cualquier otra combinación → `RAISE 'TRANSICION_INVALIDA'` con `{ estadoActual, accion }` (409, código ya
  existente). `RECHAZAR` sin motivo → `RAISE 'VALIDACION'`.

- **Devolución:** tras bloquear el subpedido, bloquea sus productos `ORDER BY product_id FOR UPDATE` (mismo orden
  de `id` que `crear_pedido`) y llama a `inventario_devolver(...)`: `UPDATE products SET stock = stock + :n`,
  movimiento `DEVOLUCION` con motivo (`Cancelación del cliente` o `Rechazado: <motivo>`) y auditoría
  `STOCK_DEVUELTO` por producto. Una devolución por subpedido: el cambio de estado y la devolución van en la
  misma transacción y el estado final impide repetirla.
- **Sin ciclos de bloqueo:** `crear_pedido` solo bloquea productos (en orden de id) y crea filas nuevas que
  nadie más conoce; `cambiar_estado_subpedido` bloquea subpedido → productos (orden de id); la 003 bloquea
  puesto → producto. Nadie bloquea un producto y luego un puesto o subpedido, así que no hay ciclo posible.
- **Reglas que no dependen del estado del puesto:** el comerciante puede operar sus subpedidos aunque el puesto
  se suspenda después (los pedidos en curso deben poder cerrarse). Es un supuesto nuevo (spec, Supuestos).

## R5. Idempotencia (`Idempotency-Key`)

- **Decisión (del usuario):** el front genera un UUID por intento de checkout y lo envía en la cabecera
  `Idempotency-Key`; `orders` tiene `UNIQUE (customer_id, idempotency_key)`. Repetición → el pedido existente
  con **200** (la primera vez, **201**), sin descontar de nuevo.
- **Cabecera ausente o no UUID** → 400 `VALIDACION` (la constitución VII la exige en crear pedido).
- **Añadido:** `request_hash` en `orders`; la misma clave con otro contenido → 409 `OPERACION_NO_PERMITIDA`
  (`regla = 'CLAVE_IDEMPOTENCIA_REUTILIZADA'`). Evita que un reintento "mudado" devuelva silenciosamente un
  pedido distinto del que el cliente cree haber pedido.
- **Concurrencia de la misma clave:** el `pg_advisory_xact_lock` del paso 1 de R3 hace que la segunda petición
  espere a que la primera termine y entonces vea su pedido; el `UNIQUE` queda como red de seguridad.
- **Fallos de negocio no consumen la clave:** un 409 por stock revierte la transacción y no deja fila; reintentar
  con la misma clave vuelve a evaluar. El front genera una clave nueva cuando el cliente cambia el carrito.
- **Alcance:** la clave es por cliente; no caduca (el `UNIQUE` basta para el piloto).

## R6. Cantidades y redondeo

- **Cantidades** como texto decimal en la API (`"1.250"`, igual que el stock de la 003) y en milésimas enteras
  en el dominio; en BD `numeric(10,3)`.
- **Reglas de cantidad** en `@mercado/shared`: POR_UNIDAD entero ≥ 1; POR_KILO ≥ 0,25 y múltiplo de 0,25;
  máximo 100 por línea (límite añadido para acotar importes). El front las usa para validar; la API las valida
  con el mismo esquema y `crear_pedido` las repite.
- **Subtotal por línea** = `precio_unitario_céntimos × cantidad`, redondeado al céntimo **hacia arriba en la
  mitad** (`ROUND` de `numeric`; en TypeScript, `Math.floor((precio × milésimas + 500) / 1000)` con enteros).
  Ejemplo: 350 × 0,25 = 87,5 → 88. El subtotal nunca baja de **1 céntimo** (`GREATEST(1, …)`): un producto de
  1 céntimo por kilo a 0,25 kg daría 0 y violaría el `CHECK > 0`. **Total del pedido** = suma de los subtotales redondeados (el cliente ve
  la misma suma que el comerciante). Los importes de subpedido y pedido son `bigint`; los de línea, `integer`.
- **Añadido a la spec:** esta regla de redondeo (Supuestos).

## R7. Estado derivado del pedido

Se calcula, no se guarda (spec FR-018), en el dominio y se devuelve en las vistas:

1. Sin subpedidos vigentes (todos CANCELADO o RECHAZADO) → `CANCELADO`.
2. Todos los vigentes `ENTREGADO` → `ENTREGADO`.
3. Todos los vigentes `LISTO` o `ENTREGADO` (al menos uno `LISTO`) → `LISTO`.
4. Todos los vigentes `PENDIENTE` → `PENDIENTE`.
5. Cualquier otro caso (hay avance parcial) → `EN_PROCESO`.

"Vigente" = no `CANCELADO` ni `RECHAZADO`. La lista del cliente y la del admin calculan el estado a partir de
los subpedidos cargados con el pedido (sin N+1: una consulta de subpedidos para los pedidos de la página). El
admin no filtra por estado derivado en esta spec.

**Nota:** la máquina de estados del pedido de la ficha §7 (`ESPERANDO_REPARTIDOR … EN_CAMINO`) es la del flujo
con reparto; esta spec define solo los estados de recojo por subpedido y su derivación. Las specs 008 a 011
ampliarán el pedido sin cambiar estos.

## R8. Visibilidad pública sin cruzar módulos: la vista `v_puestos_publicos`

- **Decisión:** `market` publica en la migración una vista de solo lectura,
  `v_puestos_publicos (stall_id, code, name, description, image_path, sector_name)`, que une `stalls`, `stores`,
  `sectors` y `users` con `stalls.status = 'ACTIVO' AND users.status = 'ACTIVA'`. Es el contrato de "qué puestos
  son públicos". `market` la usa para el listado y el detalle de tienda; `catalog` la une a `products` en sus
  consultas públicas. Ningún módulo lee las tablas de otro: `catalog` depende de la vista, no de `stalls`/`users`.
- Todo puesto tiene fila en `stores` (se crea al crear el puesto), así que el `JOIN` interno no oculta puestos.
- **Producto visible** = `products.status = 'ACTIVO'` ∧ puesto en la vista. Producto inactivo, de puesto no
  público o inexistente → el mismo 404 `NO_ENCONTRADO` (una sola consulta, un solo camino de respuesta).
- **Disponibilidad:** `Disponible` si el stock alcanza la cantidad mínima de compra (POR_UNIDAD ≥ 1; POR_KILO ≥
  0,25); si no, `Agotado`. Con 0,1 kg ya no se puede comprar, por eso se muestra Agotado. Nunca se expone el
  stock. **Añadido a la spec.**
- **Categorías del filtro:** las que tienen al menos un producto visible, estén activas o no (la 003 mantiene
  visibles los productos de una categoría desactivada; si no, no habría forma de filtrarlos).
- **Drizzle:** la vista se declara con `pgView(...).existing()` para tipar las consultas; `drizzle-kit` no la
  genera (la crea la migración a mano, ADR-006).
- **Descartado:** que `catalog` consulte `stalls`/`users` (rompe el principio II); un módulo `marketplace` aparte
  (la constitución no lo lista y exigiría enmienda).

## R9. Búsqueda sin mayúsculas ni tildes y paginación

- **Decisión (del usuario):** extensión `unaccent` + índice. Como `unaccent()` no es `IMMUTABLE`, no sirve en un
  índice ni en una columna generada; se envuelve:

  ```sql
  CREATE FUNCTION normalizar_busqueda(text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    AS $$ SELECT lower(extensions.unaccent('extensions.unaccent', $1)) $$;
  ```

  y `products.search_name text GENERATED ALWAYS AS (normalizar_busqueda(name)) STORED` con índice
  `GIN (search_name gin_trgm_ops)` (extensión `pg_trgm`) para `LIKE '%texto%'`.

- **Esquema de la extensión:** en Supabase las extensiones viven en el esquema `extensions`. Para que el
  envoltorio sea idéntico en todas partes, la migración hace `CREATE SCHEMA IF NOT EXISTS extensions` y
  `CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions` (y `pg_trgm`): en Supabase ya existen y no hace
  nada; en la BD local de Docker las crea en `extensions`. `normalizar_busqueda` siempre llama a
  `extensions.unaccent` (se confirma en la verificación temprana, R15).
- **Plan B (del usuario):** si `unaccent` o `pg_trgm` no estuvieran disponibles en Supabase, `normalizar_busqueda`
  usa `translate(lower($1), 'áéíóúüñ', 'aeiouun')` (sin extensión, `IMMUTABLE`) y el índice pasa a un `btree`
  con `text_pattern_ops` para búsqueda por prefijo más `LIKE` sin índice para subcadena; con el volumen del piloto
  (~10 000 productos) sigue por debajo de 2 s. La decisión se toma en la verificación temprana y queda en la
  migración final; no hay dos versiones coexistiendo.
- **Consulta:** el texto de búsqueda se normaliza con la **misma** función (`normalizar_busqueda(:q)`), se recortan
  espacios y se escapan `\`, `%` y `_` antes de armar `'%' || :q || '%'`; todo parametrizado. La búsqueda
  "platano" encuentra "Plátano de seda" y "PLÁTANO".
- **Paginación por cursor (keyset):** orden `(search_name, id)`; el cursor opaco `after` codifica el último par
  (base64url de JSON, validado con zod; cursor inválido → 400). Respuesta `{ items, nextCursor }`; `limit` por
  defecto 20, máximo 50. Estable aunque aparezcan o desaparezcan productos entre páginas (sin saltos ni
  repeticiones sobre los ya vistos).
- **Descartado:** `OFFSET/LIMIT` (se desplaza si cambian los datos) y `ILIKE` con `lower()` sin normalizar tildes.

## R10. Caché corta y límite de peticiones en el marketplace

- **Caché (del usuario):** los **listados** públicos responden `Cache-Control: public, max-age=60` (el
  `no-store` global de `/api/v1` se sustituye solo en esas rutas); los **detalles** (tienda y producto) y las
  rutas autenticadas conservan `no-store`. Efecto aceptado: un listado puede mostrar hasta 60 s un precio,
  un "Agotado" o un producto recién desactivado; la fuente de verdad sigue siendo la BD, y la confirmación del
  pedido siempre recalcula.
- **Redis:** no se usa para esta caché (principio V: el sistema es correcto sin él); la caché es HTTP
  (navegador y CDN). Un `ETag` no se añade.
- **Límite de peticiones (IX):** el guard por IP existente se aplica a los endpoints públicos con una cuota
  generosa (120/min/IP, configurable) y a `POST /orders` por usuario autenticado.

## R11. Auditoría escrita desde SQL

- **Acciones nuevas (8):** `PEDIDO_CREADO`, `SUBPEDIDO_ACEPTADO`, `SUBPEDIDO_RECHAZADO`, `SUBPEDIDO_LISTO`,
  `SUBPEDIDO_ENTREGADO`, `PEDIDO_CANCELADO`, `STOCK_DESCONTADO`, `STOCK_DEVUELTO`. Total del `CHECK`: 40 + 8 = 48
  (`DROP` + `ADD` con la lista completa).
- **Mapeo (interpretación):** no hay `SUBPEDIDO_CANCELADO`; el cliente cancela por subpedido y se registra
  `PEDIDO_CANCELADO` con entidad `SUBPEDIDO`, e incluye `pedidoCancelado: true` si con esa cancelación el estado
  derivado del pedido pasó a `CANCELADO`. `STOCK_DESCONTADO` y `STOCK_DEVUELTO` se registran **por producto**
  (entidad `PRODUCTO`).
- **Detalles estrictos:** `DETALLES_POR_ACCION` (TypeScript) define la forma de cada acción (sin datos del
  cliente más que ids). Como el SQL escribe `audit_log` directamente, **una prueba lee las filas creadas por las
  funciones y las valida con `validarDetalles`**: así SQL y TypeScript no pueden divergir.
- **Misma transacción:** la auditoría se inserta dentro de la función; si la función falla, no queda rastro de
  una operación que no ocurrió (FR-038 de la 001).

## R12. Errores

- **Nuevo código:** `STOCK_INSUFICIENTE` → 409 (`CodigoError`, `ESTADO_HTTP_POR_CODIGO`, contrato). Es el único
  código nuevo; la 003 decidió no añadir ninguno, pero esta spec lo pide expresamente.
- **Reutilizados:** `OPERACION_NO_PERMITIDA` 409 (`details.regla`: `PRODUCTO_NO_DISPONIBLE`,
  `CLAVE_IDEMPOTENCIA_REUTILIZADA`), `TRANSICION_INVALIDA` 409, `NO_ENCONTRADO` 404, `VALIDACION` 400,
  `NO_AUTENTICADO` 401, `ACCESO_DENEGADO` 403.
- **Traductor SQL → HTTP:** `orders/infrastructure/errores-funciones.ts` mapea `message` + `detail` de la
  excepción (`P0001`) a `ErrorDominio` con su `details`; una excepción con otro código o sin formato conocido →
  500 `ERROR_INTERNO` (nunca se filtra el texto de PostgreSQL).

## R13. 404 idéntico (RB-01) y la constitución IX

- **Decisión (del usuario):** subpedido o pedido ajeno → 404 `NO_ENCONTRADO` idéntico al de uno inexistente
  (mismo código, cuerpo y cabeceras). La constitución IX pide 403 ante acceso no autorizado a puestos y productos.
- **Cómo se concilia:** el rol sigue dando 403 (`RolesGuard`: un cliente no entra a la bandeja del comerciante).
  La **propiedad de un pedido o subpedido** responde 404 para no revelar la existencia de ids ajenos (como ya hace
  la 003 con un producto de otro puesto bajo un puesto propio). Se registra en Complexity Tracking.
- **Rutas planas:** `/me/orders/...` y `/me/sub-orders/...` derivan la propiedad del `JOIN` (R4), sin id de puesto
  en la URL. Para listar, el comerciante obtiene sus puestos con `AccesoPuestos.listarPropios` y el filtro
  `stallId` opcional que no sea suyo devuelve lista vacía (no hay 403 ni pista).
- **Auditoría del intento:** un 404 de propiedad no se audita como `ACCESO_DENEGADO` (no hay un puesto propio
  que referenciar); se cuenta en los logs de petición. Es una diferencia consciente con la 002 y la 003.

## R14. Web (móvil primero, Next 16)

- **Carrito en localStorage:** clave `mercado.carrito.v1` con `{ version: 1, lineas: [{ productId, stallId,
stallCode, stallName, nombre, modoVenta, presentacion, precioCentimos, cantidad, imagenUrl }] }`. Los precios
  guardados son solo de referencia: al abrir el carrito se consultan los vigentes con
  `GET /marketplace/products/lookup?ids=…` (hasta 50 ids; devuelve solo los productos visibles, con precio y
  disponibilidad actuales) y se avisa de cambios o de productos que ya no están. Cantidades guardadas en
  milésimas enteras (`number`), nunca como flotantes.
- **Robustez:** todo acceso a `localStorage` va en `try/catch` y el carrito se valida con zod al leerlo (un JSON
  corrupto se descarta); evento `storage` para sincronizar pestañas; sin `localStorage` el carrito vive en
  memoria de la pestaña y se avisa.
- **Checkout:** sin sesión, "Confirmar" lleva a `/ingresar?siguiente=/carrito` y vuelve conservando el carrito;
  un usuario con otro rol ve un aviso (solo CLIENTE compra). La clave de idempotencia (`crypto.randomUUID()`)
  se genera al abrir la confirmación, se reutiliza en los reintentos tras un fallo de red y se regenera si el
  carrito cambia o tras una respuesta de negocio (409/400). Con 201 o 200 se vacía el carrito y se va al detalle
  del pedido. El botón se deshabilita mientras la petición está en curso.
- **Rutas nuevas (App Router):** `/` (tiendas y buscador; sustituye la portada actual), `/tienda/[stallId]`,
  `/buscar`, `/producto/[productId]`, `/carrito`, `/pedidos`, `/pedidos/[orderId]`, `/mi-puesto/pedidos` (bandeja
  del comerciante, todos sus puestos con filtro de estado) y `/admin/pedidos`. Antes de tocar `apps/web` se lee
  `apps/web/AGENTS.md` y la guía de Next 16 (CLAUDE.md); se mantiene el patrón de la 003 (`'use client'` con
  `<Suspense>` para `useParams` y `useSearchParams`, `<img>` con respaldo en lugar de `next/image`).
- **Imágenes:** URL pública del bucket (`mercado-imagenes`) con marcador genérico si falta o falla.

## R15. Estrategia de pruebas

- **Unitarias (Vitest, sin BD):** dominio de `orders` (transiciones, estado derivado, subtotal y redondeo),
  dominio de `inventory`, esquemas compartidos (cantidades por modo, sin aceptar `priceCents`), cursor de
  paginación, normalización de búsqueda, pruebas de arquitectura.
- **Integración (Vitest + Supertest + PostgreSQL y Redis reales de Docker, puertos de pruebas 54329/63799):** las
  funciones SQL y los endpoints; **sin dobles de BD**.
- **Concurrencia (RB-03), BD real de pruebas:** 20 peticiones simultáneas de 1 unidad sobre stock 5 → exactamente
  5 reciben 201 y 15 reciben 409 `STOCK_INSUFICIENTE`; stock final 0, nunca negativo; la suma de movimientos
  `DESCUENTO` = stock inicial − final = 5. Se repite con ítems en distinto orden (anti-deadlock), con un pedido de
  dos puestos y con cancelar/rechazar a la vez (una sola devolución).
- **Verificación temprana contra Supabase real** (como T034a de la 003): script `verificar-pedidos` que abre una
  conexión a la BD real, empieza una transacción, aplica el SQL de la migración, crea datos temporales, ejecuta
  `crear_pedido` y `cambiar_estado_subpedido`, comprueba la disponibilidad de `unaccent`/`pg_trgm`, el
  `search_path` y que `anon`/`authenticated` no pueden ejecutar las funciones, y termina con **`ROLLBACK`**: no
  queda nada en remoto. Se ejecuta antes de construir los endpoints para ajustar la migración si la realidad
  difiere de la BD local.
- **E2E móvil (Playwright, 375 px):** tienda → carrito con 2 puestos → pedido → el comerciante acepta → el
  cliente ve el estado.
- **Matriz de aislamiento:** comerciante A frente a subpedidos de B (404 idéntico campo a campo); cliente X frente
  a pedidos de Y; roles equivocados (403); sin sesión (401).

## R16. Migración y despliegue

- **Una sola migración aditiva** `supabase/migrations/<timestamp>_marketplace_pedidos.sql`: extensiones,
  `normalizar_busqueda`, columna generada `products.search_name` e índices, tablas nuevas con RLS sin políticas,
  vista `v_puestos_publicos`, funciones, privilegios, y `DROP`/`ADD` del `CHECK audit_log_action_valida` con 48
  acciones. No altera ni borra datos; la columna `search_name` se calcula sola para los productos existentes.
- **Generación:** `pnpm --filter api db:generate` crea tablas y FK; el resto se añade a mano en el mismo archivo
  (ADR-006).
- **Compatibilidad hacia atrás:** la API anterior (spec 003) sigue funcionando con la nueva migración (solo se
  añaden objetos). Por eso se puede aplicar la migración a producción **antes** del merge, como pidió el usuario.
- **Orden de cierre:** dry-run (`supabase db push --dry-run`) → `supabase db push --remote` → merge a `main` →
  despliegue → verificación en celular → evidencia → PR de cierre.
- **Riesgo conocido:** `ALTER TABLE products ADD COLUMN … GENERATED … STORED` reescribe la tabla; con el volumen
  del piloto (≤ 10 000 filas) es instantáneo. Se anota en la evidencia.

## R17. Datos de demostración

La semilla local `dev:seed-catalogo` ya crea productos de FRU-01 y FRU-02 con stock 0. Se amplía (o se añade
`dev:seed-pedidos`) con stock inicial, un cliente de demostración y un segundo comerciante para recorrer el flujo
a mano y para Playwright. No hay datos en producción creados por la migración.

## R18. Pendientes que esta spec deja (para convergencia o la 008+009)

- El ajuste manual de stock de la 003 no escribe `stock_movements` (el tipo `AJUSTE` queda reservado en el
  `CHECK`); se incorporará cuando haya reportes de inventario.
- Subpedidos pendientes de un puesto que se quedó sin comerciante: solo el cliente puede cancelarlos.
- Expiración de pedidos PENDIENTE sin atender y notificaciones al comerciante/cliente: 008+009 y posteriores.
- Limpieza de carritos de localStorage de otras versiones: se descarta cualquier carrito con `version` distinta.
