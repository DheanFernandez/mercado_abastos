---
description: 'Lista de tareas de 005-marketplace-pedidos'
---

# Tasks: Marketplace público, carrito multivendedor y pedidos

**Input**: documentos de diseño en `specs/005-marketplace-pedidos/` ([spec.md](spec.md), [plan.md](plan.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/openapi.yaml](contracts/openapi.yaml),
[quickstart.md](quickstart.md)).

**Tests**: obligatorias (constitución, principio XI). Unitarias de dominio y esquemas, integración de funciones SQL y
endpoints contra PostgreSQL y Redis reales (sin dobles de BD), concurrencia RB-03 contra la BD real de pruebas,
aislamiento RB-01 y Playwright a 375 px. Las pruebas se escriben **antes** que el código que prueban y deben fallar
primero. Cada prueba lleva el requisito en el nombre (`"RB-03 ..."`, `"RB-01 ..."`, `"FR-012 ..."`, `"SC-003 ..."`).
No se debilitan, saltan ni borran para que pasen.

**Organización**: tres bloques con punto de control al final de cada uno (A: datos, funciones SQL y API; B: reglas,
transiciones, aislamiento, idempotencia y concurrencia; C: pantallas móviles, e2e y despliegue). Dentro de un bloque,
una fase por tema.

**Revisión**: como en la 003, el agente se detiene **por bloque** (A, B, C) y espera la revisión del usuario; los
puntos de control de las fases son comprobaciones, no paradas. Si algo falla o aparece algo no previsto, se detiene
antes y propone el cambio en spec/plan. Los bloques A y B tocan inventario, estados y permisos: su diff se revisa
explícitamente (CLAUDE.md, constitución). **Acciones sobre producción (`db push`, merge, despliegue) solo con
aprobación expresa del usuario en el momento.**

## Bloques de implementación (agrupación de fases)

| Bloque                                | Fases      | Qué deja funcionando                                                                                                                                                |
| ------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Migración, funciones SQL y API** | 1, 2, 3, 4 | Contratos, migración, `crear_pedido` y `cambiar_estado_subpedido`, verificación temprana en Supabase real, marketplace público y pedidos por API (camino principal) |
| **B. Reglas y garantías**             | 5, 6, 7, 8 | Transiciones exhaustivas, precio ignorado, RB-01 (404 idéntico), idempotencia, concurrencia RB-03, semilla                                                          |
| **C. Pantallas, e2e y despliegue**    | 9, 10, 11  | Pantallas móviles, e2e a 375 px, `db push`, merge, verificación en celular, evidencia y PR de cierre                                                                |

## Formato: `[ID] [P?] [Historia] Descripción`

- **[P]**: se puede hacer en paralelo (archivos distintos, sin dependencias pendientes).
- **[USn]**: historia de la spec (US1 explorar, US2 carrito, US3 confirmar pedido, US4 comerciante, US5 seguimiento y
  cancelación del cliente, US6 admin).

## Convenciones de rutas

- API: `apps/api/src/modules/{orders,inventory}/{domain,application,infrastructure,presentation}/`; casos públicos en
  `catalog/application/marketplace/` y `market/application/marketplace/`.
- Unitarias junto al código (`*.spec.ts`, `pnpm test`); integración en `apps/api/test/*.e2e-spec.ts`
  (`pnpm test:infra:up` y `pnpm --filter api test:e2e`). Playwright en `apps/web/e2e/`.
- Compartido: `packages/shared/src/{orders,marketplace}/`. Web: `apps/web/src/`.
- Se reutilizan sin copiar: `Transacciones`, `AUDIT_RECORDER`, `ErrorDominio`, `@Roles`, `@Publico`, `LimiteIpGuard`,
  `ZodValidationPipe`, `UsuarioActual`, `ESQUEMA_ERROR`, `AccesoPuestos` (market), `AlmacenImagenes`,
  `cantidadAMilesimas`/`milesimasACantidad` (shared).
- Entorno: Windows + PowerShell; los `.env` están ignorados; nunca secretos en el repo.

---

# BLOQUE A — Migración, funciones SQL y API

## Phase 1: Contratos compartidos (Bloque A)

**Propósito**: enums, esquemas, cálculo de subtotal, lógica pura del carrito, código de error y acciones de auditoría.

- [x] T001 [P] Crear `packages/shared/src/orders/enums.ts` con `EstadoSubpedido` (`PENDIENTE`, `ACEPTADO`, `LISTO`, `ENTREGADO`, `CANCELADO`, `RECHAZADO`), `EstadoPedido` (`PENDIENTE`, `EN_PROCESO`, `LISTO`, `ENTREGADO`, `CANCELADO`), `EstadoPago` (`NO_APLICA`), `MetodoEntrega` (`RECOJO`), `AccionSubpedido` (`ACEPTAR`, `RECHAZAR`, `MARCAR_LISTO`, `ENTREGAR`, `CANCELAR`), `ReglaPedido` (`PRODUCTO_NO_DISPONIBLE`, `CLAVE_IDEMPOTENCIA_REUTILIZADA`) y los límites como `as const` (50 líneas, cantidad máxima 100 por línea, kilo mínimo 250 milésimas y paso 250)
- [x] T002 [P] Escribir `packages/shared/src/orders/schemas.spec.ts` (debe fallar): `cantidadPedidoSchema(modo)` — POR_UNIDAD acepta `"1"`, `"3"` y rechaza `"0"`, `"1.5"`, `"-1"`; POR_KILO acepta `"0.25"`, `"0.5"`, `"1.75"` y rechaza `"0.1"`, `"0.3"`, `"0"`, `"100.25"`; `CrearPedidoInput` exige 1 a 50 ítems, `productId` UUID y **descarta sin error** los campos de precio (`priceCents`, `unitPrice`, `total`) que lleguen (FR-010, SC-004); `RechazoInput` motivo 5–200 recortado; `FiltrosProductosInput` (`q` ≤ 80, `limit` 1–50, `categoryId` UUID, `after` ≤ 300); mensajes en español
- [x] T003 Implementar `packages/shared/src/orders/schemas.ts` y `packages/shared/src/marketplace/schemas.ts` con zod hasta que pase T002 (`z.object` sin `strict` en el cuerpo del pedido, con un comentario que explica por qué)
- [x] T004 [P] Escribir `packages/shared/src/orders/subtotal.spec.ts` y `carrito.spec.ts` (deben fallar): `calcularSubtotalCentimos(350, 250) = 88`, `(350, 1000) = 350`, `(1, 250) = 1` (el subtotal nunca baja de 1 céntimo, research R6), `(9999999, 100000)` sin desbordar; carrito puro: agregar combina el mismo producto sumando milésimas, rechaza cantidad inválida por modo, quitar, cambiar cantidad, total por puesto y general, `serializar`/`leer` con `version`, JSON corrupto o de otra versión → carrito vacío (research R14)
- [x] T005 Implementar `packages/shared/src/orders/subtotal.ts` (`Math.max(1, Math.floor((precio * milésimas + 500) / 1000))`, enteros) y `packages/shared/src/orders/carrito.ts` (funciones puras e inmutables, sin DOM) hasta que pase T004
- [x] T006 [P] Crear `packages/shared/src/orders/types.ts` y `packages/shared/src/marketplace/types.ts` con los DTO del contrato (`TiendaPublica`, `ProductoPublicoResumen`, `ProductoPublico`, `PaginaProductos`, `Pedido`, `Subpedido`, `ItemPedido`, `PaginaPedidos`, `PaginaSubpedidos`, `CarritoLinea`) y exportar `orders/` y `marketplace/` desde `packages/shared/src/index.ts`
- [x] T007 [P] Añadir `STOCK_INSUFICIENTE` (409) a `packages/shared/src/errors.ts` (`CodigoError` y `ESTADO_HTTP_POR_CODIGO`) y al enum de errores de `apps/api/src/common/http/openapi.ts`; ampliar la prueba existente de códigos sin debilitarla
- [x] T008 [P] Añadir las 8 acciones nuevas (`PEDIDO_CREADO`, `SUBPEDIDO_ACEPTADO`, `SUBPEDIDO_RECHAZADO`, `SUBPEDIDO_LISTO`, `SUBPEDIDO_ENTREGADO`, `PEDIDO_CANCELADO`, `STOCK_DESCONTADO`, `STOCK_DEVUELTO`) a `packages/shared/src/audit/acciones.ts` (total 48)
- [x] T009 [P] Ampliar `apps/api/src/modules/audit/domain/detalles-por-accion.spec.ts` (debe fallar) con el detalle válido e inválido de cada acción nueva según [data-model.md](data-model.md) (objetos estrictos; rechazo de claves de datos personales como `nombreCliente`)
- [x] T010 Añadir en `apps/api/src/modules/audit/domain/detalles-por-accion.ts` los esquemas de las 8 acciones hasta que pase T009

**Punto de control**: `pnpm --filter @mercado/shared test`, `pnpm test` y `pnpm build` en verde.

---

## Phase 2: Esquema, migración y funciones SQL (Bloque A)

**Propósito**: tablas, objetos de apoyo y las dos funciones atómicas, con la verificación temprana contra Supabase real.

- [x] T011 Crear los esquemas Drizzle: `apps/api/src/modules/orders/infrastructure/schema.ts` (`orders`, `sub_orders`, `order_items` con sus `CHECK`, FK e índices de [data-model.md](data-model.md)), `apps/api/src/modules/inventory/infrastructure/schema.ts` (`stock_movements`), la columna generada `search_name` en el esquema de `products` de `catalog`, y exportarlos desde `apps/api/src/database/schema/index.ts`
- [x] T012 [P] Escribir `apps/api/test/pedidos-esquema.e2e-spec.ts` (debe fallar): `CHECK` de cantidades por modo, importes > 0, estados, `reason` obligatorio solo si `RECHAZADO`, `payment_status` y `delivery_method`; `UNIQUE (customer_id, idempotency_key)`, `(order_id, stall_id)` y `(sub_order_id, product_id)`; `stock_movements` (`stock_after >= 0`, tipo, motivo); `normalizar_busqueda('PLÁTANO Ñandú') = 'platano nandu'` y `products.search_name` poblada para productos previos; la vista `v_puestos_publicos` incluye solo puestos ACTIVO con comerciante ACTIVA (excluye puesto INACTIVO, SUSPENDIDO y cuenta de comerciante SUSPENDIDA); el `CHECK` de auditoría admite las **48** acciones y rechaza otra; `has_function_privilege` de `PUBLIC` es falso para las 5 funciones; migración **aditiva** (datos previos de las specs 001 a 003 intactos); idempotencia de `aplicarMigraciones`; bloque de roles omitido en una BD sin `anon`/`authenticated`
- [x] T013 Verificar en el Docker de pruebas que `unaccent` y `pg_trgm` existen (`CREATE EXTENSION`) y generar la migración con `pnpm --filter api db:generate` (ADR-006); completar a mano en el mismo archivo `supabase/migrations/<timestamp>_marketplace_pedidos.sql`, **en este orden**: `CREATE SCHEMA IF NOT EXISTS extensions` y extensiones `WITH SCHEMA extensions` → `normalizar_busqueda` → (lo generado: tablas, `search_name`, `DROP`/`ADD` del `CHECK audit_log_action_valida` con las **48** acciones, FK, índices) → índice GIN trigrama → RLS sin políticas → vista `v_puestos_publicos`. Si el `ADD COLUMN … GENERATED` generado queda antes de la función, moverlo después
- [x] T014 [P] Escribir `apps/api/test/pedidos-crear-sql.e2e-spec.ts` (debe fallar), llamando a `crear_pedido` directamente con SQL: camino feliz con 2 puestos (pedido, 2 subpedidos `PENDIENTE`, snapshots de nombre, precio, modo y cantidad, subtotales y total, stock descontado, un movimiento `DESCUENTO` por producto, `PEDIDO_CREADO` y un `STOCK_DESCONTADO` por producto, `payment_status = 'NO_APLICA'`); `"RB-03 todo o nada"`: un ítem sin stock → `RAISE STOCK_INSUFICIENTE` con la lista `{productId, nombre, solicitado, disponible}` y **ninguna** fila nueva (pedido, subpedidos, ítems, movimientos, auditoría) ni cambio de stock; producto inactivo, puesto no ACTIVO, cuenta del comerciante suspendida y producto inexistente → `OPERACION_NO_PERMITIDA` con la lista y `regla = 'PRODUCTO_NO_DISPONIBLE'`; cantidad inválida por modo y más de 50 líneas → `VALIDACION`; precedencia VALIDACION → NO_DISPONIBLE → STOCK; líneas repetidas se suman; redondeo 350 × 0,25 = 88; `p_ctx` llega a la auditoría
- [x] T015 Añadir a la migración las funciones `inventario_descontar(...)` y `crear_pedido(p_cliente_id, p_idempotency_key, p_items jsonb, p_ctx jsonb default '{}')` según research R3 (`SECURITY DEFINER`, `SET search_path = public, pg_temp`, bloqueo consultivo por transacción, `SELECT … ORDER BY id FOR UPDATE`, validación completa antes de escribir, `UPDATE … WHERE stock >= :n` exigiendo 1 fila, `RAISE EXCEPTION '<CODIGO>' USING ERRCODE = 'P0001', DETAIL = '<json>'`) hasta que pase T014
- [x] T016 [P] Escribir `apps/api/test/pedidos-estado-sql.e2e-spec.ts` (debe fallar), llamando a `cambiar_estado_subpedido` directamente: `ACEPTAR`, `MARCAR_LISTO`, `ENTREGAR` en orden; `RECHAZAR` con motivo (stock vuelve, movimiento `DEVOLUCION` con motivo `Rechazado: …`, `STOCK_DEVUELTO` por producto, `SUBPEDIDO_RECHAZADO`); `CANCELAR` del cliente (stock vuelve, `PEDIDO_CANCELADO` con `pedidoCancelado`); repetir la acción → `TRANSICION_INVALIDA` sin segunda devolución; subpedido de otro puesto o de otro cliente → `NO_ENCONTRADO`; `RECHAZAR` sin motivo → `VALIDACION`
- [x] T017 Añadir a la migración `inventario_devolver(...)`, `cambiar_estado_subpedido(...)` según research R4 (alcance del actor dentro del bloqueo del subpedido, devolución con bloqueo de productos `ORDER BY id`) y el bloque de privilegios: `REVOKE ALL … FROM PUBLIC` y, dentro de `DO $$ … IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') …`, `REVOKE` a `anon` y `authenticated` y `GRANT EXECUTE` a `service_role`; `COMMENT` en cada función; hasta que pasen T012 y T016
- [x] T018 **Verificación temprana contra Supabase real** (como T034a de la 003, **antes de construir los endpoints**): crear `apps/api/src/scripts/verificar-pedidos.ts` y el script `pedidos:verificar` en `apps/api/package.json`. Con la cadena de conexión de `apps/api/.env.supabase` (ignorado; si falta, pedírsela al usuario y no guardarla), abre una transacción, aplica el SQL de la migración, crea datos temporales (usuarios, puesto, producto), ejecuta `crear_pedido` y `cambiar_estado_subpedido`, comprueba `unaccent` y `pg_trgm`, `search_path`, que `anon`/`authenticated` no tienen `EXECUTE` y que `normalizar_busqueda` funciona, y termina **siempre con `ROLLBACK`** (nada queda en remoto). Si algo difiere de la BD local, ajustar la migración **antes de seguir**; si `unaccent`/`pg_trgm` no estuvieran disponibles, aplicar el plan B de research R9 y rehacer T012/T013. Registrar el resultado en `docs/evidencias/005.md`
- [x] T019 Ajustar las pruebas existentes que fijen la lista o el número de acciones de auditoría (40) o de tablas (`apps/api/test/esquema.e2e-spec.ts`, `catalog-esquema.e2e-spec.ts`, `market-esquema.e2e-spec.ts`, `auditoria.e2e-spec.ts` si aplica) sin debilitarlas

**Punto de control (revisión explícita: inventario y SQL)**: `pnpm test`, `pnpm --filter api test:e2e` y `pnpm build` en verde; revisar el SQL de la migración y el resultado de T018.

---

## Phase 3: US1 — Marketplace público (P1) (Bloque A)

**Meta**: cualquiera ve tiendas, tienda, búsqueda global y detalle sin sesión; 404 idéntico donde corresponde.

**Prueba independiente**: [quickstart.md](quickstart.md) §3 pasos 1–2.

- [x] T020 [P] [US1] Escribir `apps/api/test/marketplace-publico.e2e-spec.ts` (debe fallar): tiendas solo de puestos ACTIVO con comerciante ACTIVA (FR-001); tienda pública y su 404 idéntico para puesto inactivo, suspendido, comerciante suspendido, inexistente e id no UUID (FR-005); productos de la tienda solo ACTIVOS con filtro por categoría (FR-002); `"FR-002 búsqueda sin mayúsculas ni tildes"` ("platano", "PLÁTANO" y "Platano" encuentran "Plátano de seda") en tienda y global; `%`, `_` y `\` en `q` se tratan como texto; búsqueda global con filtro y **paginación por cursor sin repetir ni omitir** (30 productos, `limit` 10; cursor inválido → 400); detalle con hasta 3 imágenes (principal primero), precio, modo de venta y `available`; sin imágenes → `imageUrl` nulo; **el cuerpo nunca contiene `stock`**; `available = false` con stock 0 y con 0,1 kg en un producto por kilo; detalle de producto inactivo, de puesto no ACTIVO e inexistente → mismo código, cuerpo y cabeceras (comparados campo a campo, FR-005); categorías públicas = las que tienen un producto visible (incluida una desactivada con productos); `lookup` devuelve solo visibles y rechaza más de 50 ids; `Cache-Control: public, max-age=60` en los listados y `no-store` en detalles y `lookup`; el límite por IP responde 429
- [x] T021 [P] [US1] Escribir pruebas unitarias (deben fallar): `apps/api/src/modules/catalog/domain/cursor.spec.ts` (codificar y decodificar, rechazo de cursor manipulado), `catalog/domain/busqueda.spec.ts` (recorte, escape de `\`, `%`, `_`, longitud máxima) y `catalog/domain/disponibilidad.spec.ts` (POR_UNIDAD ≥ 1, POR_KILO ≥ 0,25)
- [x] T022 [US1] Implementar `catalog/domain/{cursor,busqueda,disponibilidad}.ts` (sin dependencias de framework) hasta que pase T021
- [x] T023 [US1] Declarar en `apps/api/src/modules/market/infrastructure/schema.ts` la vista `v_puestos_publicos` (`pgView(...).existing()`) y crear en `market` el puerto `application/ports/tiendas-publicas.repository.ts`, `infrastructure/drizzle-tiendas-publicas.repository.ts`, los casos de uso `application/marketplace/tiendas-publicas.use-cases.ts` (listar, ver con 404 uniforme) y `presentation/marketplace-stores.controller.ts` (`@Publico`, límite por IP, caché pública solo en el listado)
- [x] T024 [US1] Declarar en `catalog/infrastructure/schema.ts` la referencia de solo lectura a `v_puestos_publicos` (la propia de `catalog`, sin importar el esquema de `market`) y crear `catalog/infrastructure/drizzle-marketplace.repository.ts` (productos de tienda, búsqueda global con `normalizar_busqueda` y cursor `(search_name, id)`, detalle, categorías con producto visible, `lookup`; imagen principal por unión lateral sin N+1; todo parametrizado), con el puerto en `catalog/application/ports/marketplace.repository.ts`
- [x] T025 [US1] Crear `catalog/application/marketplace/*.use-cases.ts` y `vistas-publicas.ts` (URL pública con `AlmacenImagenes.urlPublica`, `available`, sin stock ni estado) y `catalog/presentation/marketplace.controller.ts` (`/marketplace/categories`, `/marketplace/stores/{stallId}/products`, `/marketplace/products`, `/marketplace/products/lookup`, `/marketplace/products/{productId}`); registrar en `catalog.module.ts`
- [x] T026 [P] [US1] Crear `apps/api/src/common/http/cache-publica.ts` (utilidad que fija `Cache-Control: public, max-age=60` sobrescribiendo el `no-store` global solo en los listados) con su `cache-publica.spec.ts`, y configurar la cuota por IP de los endpoints públicos (120/min, variable de entorno en `env.schema.ts`, `.env.example` y `env.schema.spec.ts`); la cuota de crear pedido (`ORDERS_RL_CREAR` por usuario y `ORDERS_RL_CREAR_IP` por IP) se declara en las mismas tres partes
- [x] T027 [P] [US1] Ampliar `apps/api/test/arquitectura.spec.ts`: `orders/domain`, `inventory/domain` y `catalog/domain` sin importar NestJS, Drizzle ni Redis; `catalog` referencia de `market` solo el nombre `v_puestos_publicos` (no sus tablas ni repositorios); `market` no importa nada de `catalog` ni de `orders`

**Punto de control**: T020 y T021 en verde; `GET /marketplace/stores` responde en local con la semilla.

---

## Phase 4: Pedidos por API, camino principal (US3, US4, US5, US6) (Bloque A)

**Meta**: crear pedido, ver y cancelar (cliente), bandeja y transiciones (comerciante) y listado del admin, con el camino feliz y los errores principales. Las garantías a fondo van en el Bloque B.

**Prueba independiente**: [quickstart.md](quickstart.md) §3 pasos 3, 6, 7 y 8.

- [x] T028 [P] [US3] Escribir pruebas unitarias de dominio (deben fallar): `orders/domain/transiciones.spec.ts` (tabla completa de [data-model.md](data-model.md): cada (estado, acción, rol) permitido o no, finales inmutables), `orders/domain/estado-pedido.spec.ts` (derivación de research R7: todos cancelados, todos entregados, mezcla, avance parcial, un solo subpedido), `inventory/domain/movimiento.spec.ts` (coherencia `before/after` por tipo y motivo)
- [x] T029 [US3] Implementar `orders/domain/{transiciones,estado-pedido}.ts` e `inventory/domain/movimiento.ts` hasta que pase T028
- [x] T030 [P] [US3] Escribir `orders/infrastructure/errores-funciones.spec.ts` (debe fallar): el traductor convierte `message` + `detail` de `P0001` en `ErrorDominio` (`STOCK_INSUFICIENTE` con `details.productos`, `OPERACION_NO_PERMITIDA` con `regla`, `VALIDACION`, `TRANSICION_INVALIDA`, `NO_ENCONTRADO`); una excepción desconocida o con `detail` mal formado → `ERROR_INTERNO` sin filtrar texto de PostgreSQL
- [x] T031 [US3] Crear el módulo `inventory` (`inventory.module.ts`, `infrastructure/drizzle-movimientos.repository.ts`, `application/movimientos.service.ts` de solo lectura) y registrarlo en `app.module.ts`
- [x] T032 [US3] Crear `orders/infrastructure/errores-funciones.ts` y `drizzle-pedidos.repository.ts` (llamar a `crear_pedido` y `cambiar_estado_subpedido` por la conexión de servidor; leer pedido completo con ítems y subpedidos sin N+1; listar de un cliente, de todos (admin) y de unos puestos con cursor `(created_at, id)`; ver subpedido acotado al actor) con sus puertos en `application/ports/`
- [x] T033 [P] [US3] Escribir `apps/api/test/pedidos-crear.e2e-spec.ts` (debe fallar): `POST /orders` → 201 con el pedido (snapshots, total, `paymentStatus = NO_APLICA`, `deliveryMethod = RECOJO`); 401 sin sesión; 403 para COMERCIANTE, ADMIN y REPARTIDOR; 400 con campo ante falta de `Idempotency-Key`, clave no UUID, carrito vacío, más de 50 líneas y cantidades inválidas por modo (0,1 kg, 0,3 kg, 1,5 unidades, 0) (FR-008); 409 `STOCK_INSUFICIENTE` con `details.productos` y sin cambios; 409 `OPERACION_NO_PERMITIDA` con producto inactivo
- [x] T034 [US3] Crear `orders/application/crear-pedido.use-case.ts` y `presentation/orders.controller.ts` (`POST /orders`, `@Roles('CLIENTE')`, cabecera `Idempotency-Key`, 201 al crear y 200 si la clave ya existía, cuota de peticiones **por usuario autenticado** (`@LimitePorUsuario('pedido')`, clave `userId`, `ORDERS_RL_CREAR` = 30 cada 15 min) y un **tope alto por IP** como protección (`@LimitePorIp('pedido_ip')`, `ORDERS_RL_CREAR_IP` = 300 cada 15 min); prueba `pedidos-limites.e2e-spec.ts`) y los DTO de `presentation/dto.ts` con los esquemas compartidos hasta que pase T033
- [x] T035 [P] [US5] Escribir `apps/api/test/pedidos-cliente.e2e-spec.ts` (debe fallar): "Mis pedidos" lista solo los del cliente, del más reciente al más antiguo, con estado derivado y paginación por cursor (FR-020); detalle con estado de cada puesto; cancelar un subpedido PENDIENTE (200, stock devuelto, movimiento, `PEDIDO_CANCELADO`); cancelar uno ACEPTADO → 409 `TRANSICION_INVALIDA`; pedido ajeno → 404
- [x] T036 [US5] Crear `orders/application/{mis-pedidos,cancelar-subpedido}.use-case.ts` y `presentation/me-orders.controller.ts` (`GET /me/orders`, `GET /me/orders/{orderId}`, `POST /me/orders/{orderId}/sub-orders/{subOrderId}/cancel`, `@Roles('CLIENTE')`) hasta que pase T035
- [x] T037 [P] [US4] Escribir `apps/api/test/pedidos-comerciante.e2e-spec.ts` (debe fallar): bandeja de los puestos del comerciante con filtro por estado y por `stallId` propio; aceptar → listo → entregado en orden; rechazar con motivo (400 sin motivo; stock vuelve); `customerName` visible y ningún dato de contacto; transición inválida → 409; detalle del subpedido
- [x] T038 [US4] Exportar `AccesoPuestos.listarPropios` (ya existente) desde `MarketModule` si hace falta y crear `orders/application/{bandeja-comerciante,cambiar-estado-comerciante}.use-case.ts` y `presentation/me-sub-orders.controller.ts` (`GET /me/sub-orders`, `GET /me/sub-orders/{id}`, `POST …/accept`, `…/reject`, `…/ready`, `…/deliver`, `@Roles('COMERCIANTE')`) hasta que pase T037; la propiedad se resuelve en la función SQL (404 uniforme)
- [x] T039 [P] [US6] Escribir `apps/api/test/pedidos-admin.e2e-spec.ts` (debe fallar): `GET /orders` lista todos los pedidos de varios clientes con paginación por cursor y `customerName`; CLIENTE, COMERCIANTE y REPARTIDOR → 403; el admin no tiene ninguna ruta de escritura sobre pedidos (`POST`, `PUT`, `PATCH`, `DELETE` → 403 o 404 según la ruta declarada)
- [x] T040 [US6] Crear `orders/application/listar-pedidos-admin.use-case.ts` y la ruta `GET /orders` (`@Roles('ADMIN')`) en `orders.controller.ts` hasta que pase T039
- [x] T041 Crear `orders/orders.module.ts` (importa `AuthModule`, `AuditModule`, `MarketModule`, `InventoryModule`), registrarlo en `app.module.ts`, documentar las rutas en OpenAPI (`/api/docs`) y actualizar `rutas-declaradas.e2e-spec.ts` para que toda ruta nueva declare su rol o `@Publico`
- [x] T042 [P] Escribir `apps/api/test/pedidos-auditoria.e2e-spec.ts` (debe fallar): tras crear, aceptar, listo, entregar, rechazar y cancelar, el `audit_log` contiene `PEDIDO_CREADO`, `STOCK_DESCONTADO` (uno por producto), `SUBPEDIDO_ACEPTADO`, `SUBPEDIDO_LISTO`, `SUBPEDIDO_ENTREGADO`, `SUBPEDIDO_RECHAZADO`, `PEDIDO_CANCELADO` y `STOCK_DEVUELTO` con actor y rol; **cada fila escrita por SQL pasa `validarDetalles` de la acción** (consistencia SQL ↔ TypeScript, research R11); ningún detalle contiene datos personales; una operación fallida (409) no deja filas de auditoría
- [x] T043 Corregir lo que T042 detecte en la migración o en `detalles-por-accion.ts` (sin tocar la prueba)

**Notas de implementación del Bloque A (2026-11-15):** (1) T023/T024: `market` declara la vista con `pgView().existing()`; `catalog` la usa con SQL explícito (sin declarar la vista en su esquema), y la prueba de arquitectura comprueba que ningún SQL de `catalog`, `orders` ni `inventory` toca `stalls`, `stores`, `sectors` ni `users`. (2) T026/T034: la cuota de crear pedido empezó siendo por IP; **corregida al empezar el Bloque B** (decisión del usuario): por usuario autenticado (30/900 s, clave `userId`) más un tope por IP de 300/900 s; el guard por IP lee el límite también de la clase y `LimiteUsuarioGuard` cuenta por `req.usuario.id`. (3) T041: `OrdersModule` importa `AuthModule` y `MarketModule` (no `InventoryModule` ni `AuditModule`: la auditoría y el stock los escriben las funciones SQL). (4) El trigger de solo inserción de `stock_movements` bloquea `UPDATE` y `DELETE` pero **no** `TRUNCATE` (las pruebas de otras specs vacían `products` y `users` con `CASCADE`). (5) T019: `catalog-esquema.e2e-spec.ts` pasó de 40 a 48 acciones y su prueba de migración aditiva ahora aplica las migraciones posteriores a la 003.

**Punto de control A (revisión explícita: inventario, estados y permisos)**: `pnpm test`, `pnpm --filter api test:e2e`, `pnpm lint` y `pnpm build` en verde; el usuario revisa el SQL, las funciones y los controladores. **Fin del Bloque A: detenerse.**

---

# BLOQUE B — Reglas, transiciones, aislamiento, idempotencia y concurrencia

## Phase 5: Reglas y transiciones a fondo (US3, US4, US5) (Bloque B)

**Meta**: la máquina de estados y las reglas de precio y stock se cumplen exhaustivamente, en SQL y en TypeScript.

- [x] T044 [P] [US4] Escribir `apps/api/test/pedidos-transiciones.e2e-spec.ts` (debe fallar si hay divergencia): `"VIII matriz exhaustiva"` — para cada estado (6) × acción (5) × rol (CLIENTE, COMERCIANTE) ejecuta la función SQL y compara el resultado con `transiciones.ts` (mismo permitido/rechazado y mismo estado nuevo); `ENTREGADO`, `CANCELADO` y `RECHAZADO` son inmutables; 409 con `details { estadoActual, accion }`; el stock se devuelve **una sola vez** y solo en CANCELADO/RECHAZADO; cancelar o rechazar un subpedido no toca el stock de otro subpedido del mismo pedido; el estado derivado del pedido recorre PENDIENTE → EN_PROCESO → LISTO → ENTREGADO y, con todos cancelados o rechazados, CANCELADO (FR-016 a FR-019)
- [x] T045 [P] [US3] Escribir `apps/api/test/pedidos-reglas.e2e-spec.ts` (debe fallar): `"SC-004 precio manipulado se ignora"` — petición con `priceCents`, `unitPrice` y `total` falsos → el pedido usa el precio vigente y el total es el correcto; precio cambiado entre agregar al carrito y confirmar → se usa el vigente; **snapshot fijo**: editar nombre y precio del producto después no cambia el pedido ni sus ítems; `"RB-02 no confirma más que el stock"`; precedencia de errores de la spec (400 → 409 no disponible → 409 stock); redondeo del subtotal igual en SQL, API y `calcularSubtotalCentimos`; 50 líneas aceptadas y 51 rechazadas; 100 por línea aceptado y mayor rechazado; producto de un comerciante suspendido → 409 `OPERACION_NO_PERMITIDA`
- [x] T046 Corregir en la migración o en el dominio las divergencias que T044 y T045 encuentren (primero la spec si la regla estaba mal descrita), sin tocar las pruebas

**Punto de control**: T044 y T045 en verde.

---

## Phase 6: Aislamiento RB-01 y permisos (US4, US5, US6) (Bloque B)

**Meta**: nadie ve ni opera pedidos o subpedidos ajenos, y la respuesta no delata si existen.

- [x] T047 [P] [US4] Escribir `apps/api/test/rb01-pedidos.e2e-spec.ts` (matriz con `"RB-01 …"` en el nombre): el comerciante A frente a un subpedido de B — ver, aceptar, rechazar, marcar listo y entregar → **404 idéntico** al de un subpedido inexistente y al de un id no UUID (código, cuerpo comparado campo a campo y cabeceras relevantes), sin cambiar estado ni stock; la bandeja de A no incluye subpedidos de B y un `stallId` ajeno devuelve lista vacía; un comerciante al que se le quitó el puesto deja de ver sus subpedidos en la siguiente petición; el cliente X frente a un pedido de Y — ver y cancelar → 404 idéntico; un subpedido de otro pedido bajo un pedido propio → 404 (SC-005)
- [x] T048 [P] [US4] Ampliar `apps/api/test/permisos.e2e-spec.ts` con las 18 operaciones: sin sesión → 401 en las privadas; rol equivocado → 403 (cliente en bandeja, comerciante en `POST /orders`, repartidor en todo, admin en escrituras); las 7 rutas públicas responden sin sesión; toda ruta nueva declara su rol (SC-002)
- [x] T049 Corregir cualquier fuga que T047 y T048 encuentren en los casos de uso o en las funciones SQL (sin tocar las pruebas) hasta dejar la matriz en verde

**Punto de control (revisión explícita: permisos)**: T047 y T048 en verde.

---

## Phase 7: Idempotencia (US3) (Bloque B)

**Meta**: un doble toque nunca crea dos pedidos ni descuenta dos veces.

- [x] T050 [P] [US3] Escribir `apps/api/test/pedidos-idempotencia.e2e-spec.ts` (debe fallar si hay hueco): misma clave y mismo contenido → 200 con el mismo pedido, un solo pedido, **un solo conjunto** de movimientos y auditoría, y stock descontado una vez (FR-026); misma clave con otro contenido → 409 `CLAVE_IDEMPOTENCIA_REUTILIZADA`; la misma clave en dos clientes distintos no choca; `"RB-03 10 peticiones simultáneas con la misma clave"` → un 201 y nueve 200, un pedido, stock descontado una vez; un 409 por stock **no consume** la clave (al reponer stock, reintentar con la misma clave crea el pedido); orden de líneas distinto con el mismo contenido cuenta como la misma petición
- [x] T051 [US3] Ajustar `crear_pedido` (hash normalizado, bloqueo consultivo) si T050 encuentra huecos

**Punto de control**: T050 en verde.

---

## Phase 8: Concurrencia RB-03, semilla y documentación (US3) (Bloque B)

**Meta**: sin sobreventa bajo carga simultánea, comprobada contra la BD real de pruebas.

- [x] T052 [P] [US3] Escribir `apps/api/test/pedidos-concurrencia.e2e-spec.ts` (BD real del Docker de pruebas, sin dobles; `tests/concurrencia/README.md` apunta a este archivo): `"RB-03 20 peticiones simultáneas sobre stock para 5"` — 20 clientes distintos piden 1 unidad a la vez por HTTP → exactamente 5 con 201 y 15 con 409 `STOCK_INSUFICIENTE`, stock final 0 y nunca negativo, **Σ movimientos `DESCUENTO` = stock inicial − final = 5** y 5 pedidos creados (SC-003); lo mismo por kilo (stock 2,5 kg, 20 peticiones de 0,5 kg → 5 éxitos); `"RB-03 sin interbloqueos"` — pedidos con los mismos productos A y B en orden distinto (A,B y B,A) lanzados a la vez (≥ 20) → ningún error `40P01` ni 500; pedido de dos puestos que compite con otro por un producto compartido → todo o nada; cancelar y rechazar el mismo subpedido a la vez → uno 200 y el otro 409, una sola devolución; mezcla aleatoria con semilla fija de compras y cancelaciones → `stock_final = stock_inicial − ΣDESCUENTO + ΣDEVOLUCION`. Comprobar antes que el tamaño del pool de pruebas no provoque tiempos de espera ajenos a la regla
- [x] T053 [US3] Corregir la migración o el repositorio si T052 detecta sobreventa, interbloqueo o doble devolución (sin tocar la prueba) y re-ejecutar T052 **10 veces seguidas** sin fallos para descartar condiciones de carrera esporádicas
- [x] T054 [P] Escribir `apps/api/test/seed-pedidos.e2e-spec.ts` (debe fallar): la semilla de demostración crea stock inicial en los productos de FRU-01 y FRU-02, un cliente de demostración y un comerciante propietario de FRU-02; es idempotente y se niega a ejecutarse contra una BD no local
- [x] T055 Crear `apps/api/src/scripts/sembrar-pedidos.ts` y `seed-pedidos-local.ts` (mismo patrón que `sembrar-catalogo.ts`), el script `db:seed-pedidos-local` en `apps/api/package.json` y `dev:seed-orders` en el `package.json` raíz; enlazarlo desde `pnpm dev` si `seed-catalogo-local` ya lo está
- [x] T055a [P] Medir SC-007: ampliar la semilla (`--volumen`) hasta ~200 puestos y ~5 000 productos y comprobar que listados y búsqueda global responden en menos de 2 s en local; registrar el resultado en `docs/evidencias/005.md`
- [x] T056 [P] Actualizar `CLAUDE.md` (módulos `orders` e `inventory`, comando `dev:seed-orders`, numeración 005+006), `docs/00-ficha-maestra/plan-30-dias.md` y `apps/api/.env.example`; anotar en `docs/` los pendientes de research R18 (el ajuste manual de stock no escribe movimientos; subpedidos de puestos sin comerciante; expiración de pendientes)

**Notas de implementación del Bloque B (2026-11-15):** (1) Ajuste previo pedido por el usuario: el límite de crear pedido es por usuario autenticado (`LimiteUsuarioGuard`, clave `userId`, 30/900 s) más un tope por IP de 300/900 s (`ORDERS_RL_CREAR_IP`); prueba `pedidos-limites`. (2) T045, T047, T050 y T052 pasaron a la primera: la migración y los casos de uso del Bloque A ya cumplían las reglas, así que T046, T049, T051 y T053 no necesitaron cambios de código (T053: 10 ejecuciones seguidas en verde). (3) T048: las 11 operaciones privadas de pedidos entraron en la matriz de permisos y las 7 públicas se comprueban aparte. (4) T054/T055: el cliente de demostración se crea con `created_via = AUTORREGISTRO` (el `CHECK users_cliente_autorregistro` de la 001 lo exige para todo CLIENTE). FRU-01 y FRU-02 ya pertenecen al mismo comerciante en la semilla del mercado, así que la semilla añade productos en **ABA-01** (otro comerciante) para poder armar un carrito con dos puestos de dos comerciantes. (5) T055a: `sembrarVolumen` escribe por SQL (datos de medición, sin auditoría) y solo se usa con `--volumen` en BD local. (6) Pendientes de R18 anotados en `docs/pendientes-005.md`.

**Punto de control B (revisión explícita: concurrencia y permisos)**: `pnpm test`, `pnpm --filter api test:e2e`, `pnpm lint` y `pnpm build` en verde; el usuario revisa T044 a T053. **Fin del Bloque B: detenerse.**

---

# BLOQUE C — Pantallas móviles, e2e y despliegue

## Phase 9: Pantallas web (Bloque C)

**Propósito**: pantallas móviles de 360 a 412 px. Antes de empezar, leer `apps/web/AGENTS.md` y la guía de Next 16 en `node_modules/next/dist/docs/`.

- [x] T057 Leer `apps/web/AGENTS.md` y la guía pertinente de Next 16 y anotar en `plan.md` (Notas) cualquier cambio incompatible que afecte a las pantallas; comprobar cómo `/ingresar` conserva la redirección posterior (`siguiente`) y que `api()` admite cabeceras propias (`Idempotency-Key`), ajustándolos si hace falta
- [x] T058 [P] Crear `apps/web/src/lib/marketplace/api.ts` (cliente tipado de las 7 operaciones públicas) y `apps/web/src/lib/pedidos/api.ts` (crear pedido con `Idempotency-Key`, mis pedidos, cancelar, bandeja, transiciones, listado admin) con los tipos de `@mercado/shared`, siguiendo `lib/market/api.ts`
- [x] T059 [P] [US2] Crear `apps/web/src/lib/carrito/almacen.ts` (lectura y escritura de `mercado.carrito.v1` en `localStorage` con `try/catch`, alternativa en memoria y aviso, evento `storage`) y `use-carrito.ts` (hook con `useSyncExternalStore`) sobre la lógica pura de `@mercado/shared` (la lógica ya está probada en T004)
- [x] T060 [P] [US1] Crear `apps/web/src/components/marketplace/` (`TarjetaTienda`, `TarjetaProducto` con marcador genérico, `Disponibilidad` "Disponible"/"Agotado", `FiltroCategorias`, `Buscador`, `SelectorCantidad` con paso 0,25 o 1 según el modo de venta, precio en soles desde céntimos)
- [x] T061 [US1] Crear la portada `apps/web/src/app/page.tsx` como listado de tiendas con buscador (conserva el acceso a ingresar y el saludo si hay sesión) y `apps/web/src/app/(publico)/tienda/[stallId]/page.tsx` (productos, filtro por categoría, búsqueda por nombre)
- [x] T062 [US1] Crear `apps/web/src/app/(publico)/buscar/page.tsx` (búsqueda global con filtro por categoría y "Cargar más" por cursor) y `apps/web/src/app/(publico)/producto/[productId]/page.tsx` (hasta 3 imágenes con la principal primero, precio, modo de venta, disponibilidad, selector de cantidad y "Agregar al carrito"; 404 amable)
- [x] T063 [US2] [US3] Crear `apps/web/src/app/(cliente)/layout.tsx` y `carrito/page.tsx`: carrito agrupado por puesto con subtotal por puesto y total, cambiar o quitar cantidades con validación por modo, refresco de precios y disponibilidad con `lookup` y aviso de cambios o de productos que ya no están, confirmar con `Idempotency-Key` (se genera al abrir la confirmación, se reutiliza en reintentos por fallo de red y se regenera si el carrito cambia), botón deshabilitado mientras la petición está en curso, 409 `STOCK_INSUFICIENTE` y `OPERACION_NO_PERMITIDA` mostrando los productos afectados sin vaciar el carrito, sin sesión → `/ingresar` y regreso con el carrito intacto, otro rol → aviso; con 201 o 200 vacía el carrito y va al pedido
- [x] T064 [US5] Crear `apps/web/src/app/(cliente)/pedidos/page.tsx` y `pedidos/[orderId]/page.tsx` ("Mis pedidos" con estado derivado; detalle con estado por puesto, ítems, total y "Cancelar" en los subpedidos PENDIENTES con confirmación) y los componentes `components/pedidos/` (`InsigniaEstadoPedido`, `ResumenPedido`, `LineaCarrito`)
- [x] T065 [US4] Crear `apps/web/src/app/(comerciante)/mi-puesto/pedidos/page.tsx` (bandeja de los subpedidos de sus puestos con filtro por estado, nombre del cliente, ítems, y las acciones permitidas según el estado: aceptar, rechazar con motivo, marcar listo, entregar) y `components/pedidos/AccionesSubpedido.tsx`; enlazarla desde `mi-puesto`
- [x] T066 [US6] Crear `apps/web/src/app/(admin)/admin/pedidos/page.tsx` (listado de solo lectura con "Cargar más") y actualizar `components/nav-rol.tsx` (CLIENTE: Tiendas, Carrito con contador, Mis pedidos; COMERCIANTE: Pedidos; ADMIN: Pedidos)
- [x] T067 Revisar a mano las pantallas nuevas a 360, 375 y 412 px sin desplazamiento horizontal (SC-008) y registrar el resultado en `docs/evidencias/005.md`

**Punto de control**: `pnpm lint` y `pnpm build` en verde.

---

## Phase 10: Camino crítico e2e (Bloque C)

- [x] T068 [P] Escribir `apps/web/e2e/compra-multivendedor.spec.ts` (Playwright, 375 px; preparación de datos con los helpers de `apps/web/e2e/helpers.ts`: dos comerciantes con puesto y productos con stock, un cliente): `"SC-009 tienda → carrito con 2 puestos → pedido → el comerciante acepta → el cliente ve el estado"`; el carrito sobrevive a recargar la página; sin sesión, confirmar lleva a ingresar y vuelve con el carrito; un producto sin stock muestra el 409 con los productos afectados y no vacía el carrito; sin desplazamiento horizontal en las pantallas del recorrido
- [x] T068a [P] [US3] Escribir `apps/web/e2e/pedido-tres-toques.spec.ts` (Playwright, 375 px; mismos helpers): `"SC-001 pedido en 3 toques desde el carrito"` — con el cliente ya con sesión y el carrito con productos de 2 puestos cargado (precargado en `localStorage` con la versión vigente), desde `/carrito` el pedido se confirma con **como máximo 3 toques** (contados con un contador de clics/toques de la prueba: p. ej. «Confirmar pedido» → «Sí, confirmar» → ver el pedido), sin escribir datos; el pedido existe en la API (`GET /me/orders`) con el total correcto y el carrito queda vacío. Si el diseño de T063 exige más toques, se corrige el diseño de la pantalla, no la prueba
- [x] T069 Ejecutar la guía [quickstart.md](quickstart.md) §2 a §4 y corregir lo que falle (si el código y la spec difieren, se corrige primero la spec); `pnpm test:web:e2e` en verde **Cubierta por la verificación en producción (T074, celular real), por decisión del usuario; `pnpm test:web:e2e` ya está en verde (11 pruebas).**

**Punto de control C (revisión del usuario)**: `pnpm format:check`, `pnpm lint`, `pnpm test`, `pnpm --filter api test:e2e`, `pnpm test:web:e2e` y `pnpm build` en verde; el usuario prueba el flujo en local. **Fin del Bloque C de implementación: detenerse antes de desplegar.**

---

## Phase 11: Despliegue y cierre (Bloque C)

**Cada acción sobre producción exige la aprobación expresa del usuario en el momento.**

- [ ] T070 `/speckit-analyze` sin problemas críticos y `/speckit-converge`; resolver o registrar en `docs/` lo que aparezca
- [ ] T071 **Dry-run:** volver a ejecutar `pnpm --filter api pedidos:verificar` (transacción con `ROLLBACK`) con la migración **final** y `supabase db push --dry-run`; comprobar que solo aparece la migración `marketplace_pedidos` y revisar el SQL listado
- [ ] T072 **`db push` remoto** (el usuario lo llama «db push --remote»; el comando de Supabase CLI es `supabase db push` contra el proyecto enlazado, confirmar el indicador exacto en el dry-run): aplicar la migración **antes del merge** (es aditiva y la API anterior sigue funcionando); verificar objetos (5 funciones, vista, extensiones, 4 tablas, `CHECK` de 48 acciones), `products.search_name` poblada, privilegios (`anon` rechazado en `/rest/v1/rpc/crear_pedido`) y que los datos previos de las specs 001 a 003 siguen intactos (SC-009 de la 003)
- [ ] T073 Abrir el PR `005-marketplace-pedidos` con commits convencionales `feat(005): …`, esperar la CI en verde, **fusionar a `main`** (aprobación del usuario), esperar el despliegue de Render y Vercel y comprobar `GET /health/ready`
- [ ] T074 **Verificación en celular real** en la URL pública: recorrido completo con 2 puestos (tienda → carrito → pedido → el comerciante acepta → el cliente ve el estado), una cancelación con devolución de stock, un 409 por stock, sin desplazamiento horizontal; capturas en `docs/evidencias/005-capturas/`
- [ ] T075 Escribir `docs/evidencias/005.md` (criterios SC-001 a SC-009 comprobados uno por uno, matriz RB-01, resultado de concurrencia 20/5 con las 10 repeticiones, verificación temprana y posterior en Supabase real, resultado del `db push`, capturas a 375 px) y actualizar el estado de la spec a Aprobada
- [ ] T076 PR de cierre `docs(005): verificación en producción y cierre` con la evidencia; esperar CI y fusionar

---

## Dependencias y orden

- Fase 1 → Fase 2 (T018, la verificación en Supabase real, **antes** de la fase 3 y 4) → Fase 3 (marketplace) → Fase 4 (pedidos) → **Bloque B** (fases 5 a 8, en ese orden salvo T054 a T056, que pueden ir en paralelo) → **Bloque C** (fase 9 → 10 → 11).
- La fase 3 y la fase 4 son independientes entre sí tras la fase 2 (la 3 no necesita funciones de pedidos); se hacen en orden para revisar el marketplace antes de tocar inventario.
- Las tareas `[P]` de una misma fase tocan archivos distintos. La fase 9 puede empezar con T057 a T060 al cerrar el Bloque A, pero no se construyen pantallas de pedidos hasta cerrar el Bloque B.

## Paralelismo

- Fase 1: T001, T002, T004, T006, T007, T008 y T009 a la vez; luego T003, T005, T010.
- Fase 2: T012, T014 y T016 (pruebas) a la vez antes de su código (T013, T015, T017 en orden: comparten el archivo de migración).
- Fase 4: T028, T030, T033, T035, T037, T039 y T042 (pruebas) a la vez antes de su código.
- Fase 5 a 7: T044, T045, T047, T048 y T050 (pruebas) a la vez.

## Estrategia de implementación

1. **MVP:** bloque A completo (marketplace público y pedidos por API) ya permite comprar y gestionar por API; el bloque B lo blinda; el C lo hace usable desde el celular.
2. Cerrar RB-03 (fases 5, 7 y 8) y RB-01 (fase 6) antes de construir pantallas, para que la web consuma una API ya blindada.
3. Un bloque cada vez, deteniéndose a revisión al final de cada uno (CLAUDE.md, aprobación de la 003 replicada aquí).

## Phase 12: Convergence

- [x] T077 Añadir a `apps/web/e2e/compra-multivendedor.spec.ts` una aserción de que de la portada al detalle de un producto bastan 3 toques o menos (contador de clics, como en T068a), y corregir en la spec la redacción de SC-001 si se decide que SC-001 es «pedido en 3 toques desde el carrito» (así lo nombran T068a y `docs/evidencias/005.md`) per SC-001 (partial) **Hecho: aserción de ≤3 toques; la redacción de SC-001 se mantiene (decisión del usuario).**
- [x] T078 Medir con el reloj de la prueba `compra-multivendedor` el tiempo de la compra de 2 puestos (de abrir la tienda a pedido creado) y exigir menos de 3 minutos per SC-002 (partial)
