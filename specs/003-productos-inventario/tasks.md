---
description: 'Lista de tareas de 003-productos-inventario'
---

# Tasks: Productos, categorías, imágenes e inventario básico

**Input**: documentos de diseño en `specs/003-productos-inventario/` ([spec.md](spec.md), [plan.md](plan.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/openapi.yaml](contracts/openapi.yaml),
[quickstart.md](quickstart.md)).

**Tests**: obligatorias (constitución, principio XI), en **modo rápido**: unitarias de dominio, integración de
los endpoints, RB-01 en cada operación del comerciante, validaciones 400, ruta de imagen ajena rechazada y
concurrencia de stock e imágenes; Playwright solo para el camino crítico a 375 px. Las pruebas se escriben
**antes** que el código que prueban y deben fallar primero. Cada prueba lleva el requisito en el nombre
(`"FR-005 ..."`, `"RB-01 ..."`, `"SC-010 ..."`). No se debilitan ni se saltan.

**Organización**: configuración → base común → una fase por historia → RB-01 transversal → web → cierre.
Las historias se verifican por API en su fase; las pantallas se hacen en la fase web (como en la 001 y 002).

**Revisión**: en **esta spec** (aprobación del usuario del 2026-11-14, prevalece sobre CLAUDE.md solo en la 003) el
agente se detiene **por bloque** (A, B, C), con commits por fase; si algo falla o surge una decisión de diseño no
prevista, se detiene antes. Los puntos de control de las fases siguen siendo comprobaciones, no paradas.

## Bloques de implementación (agrupación de fases)

| Bloque                          | Fases         | Qué deja funcionando                                                                 |
| ------------------------------- | ------------- | ------------------------------------------------------------------------------------ |
| **A. Datos y catálogo por API** | 1, 2, 3, 4, 5 | Migración, puerto de Storage, categorías, productos y stock por API, con sus pruebas |
| **B. Imágenes y aislamiento**   | 6, 7, 8       | Imágenes de producto y tienda, matriz RB-01 completa y semilla local                 |
| **C. Pantallas y cierre**       | 9, 10         | Pantallas móviles, e2e a 375 px, evidencia y cierre                                  |

## Formato: `[ID] [P?] [Historia] Descripción`

- **[P]**: se puede hacer en paralelo (archivos distintos, sin dependencias pendientes).
- **[USn]**: historia de la spec (US1 categorías, US2 productos, US3 imágenes, US4 stock, US5 RB-01).

## Convenciones de rutas

- API: `apps/api/src/modules/catalog/{domain,application,infrastructure,presentation}/`; puerto de Storage en
  `apps/api/src/common/storage/`.
- Unitarias junto al código (`*.spec.ts`, `pnpm test`); integración en `apps/api/test/*.e2e-spec.ts`
  (`pnpm test:infra:up` y `pnpm test:e2e`). Playwright en `apps/web/e2e/`.
- Compartido: `packages/shared/src/catalog/`. Web: `apps/web/src/`.
- Se reutilizan sin copiar: `Transacciones`, `AUDIT_RECORDER` con `tx`, `ErrorDominio`, `@Roles`, `ZodValidationPipe`,
  `Contexto`/`UsuarioActual`, `ESQUEMA_ERROR`, `AccesoPuestos` (market).

---

## Phase 1: Contratos compartidos y migración (Bloque A)

**Propósito**: tipos, esquemas, acciones de auditoría, esquema de BD y migración aditiva.

- [x] T001 [P] Crear `packages/shared/src/catalog/enums.ts` con `ModoVenta` (`POR_UNIDAD`, `POR_KILO`), `EstadoProducto` (`ACTIVO`, `INACTIVO`), `ReglaCatalogo` (`PUESTO_NO_ACTIVO`, `CATEGORIA_INACTIVA`, `LIMITE_IMAGENES`) y las constantes de límites (precio máx. 9 999 999, imágenes 3, 2 097 152 B, tipos MIME) como `as const`
- [x] T002 [P] Escribir `packages/shared/src/catalog/schemas.spec.ts` (debe fallar): categoría 2–50 recortada; `CategoriaPatch` rechaza el objeto vacío; `ProductoInput` nombre 2–80, descripción ≤ 500, presentación 1–30, `priceCents` entero 1…9 999 999 (rechaza 3.5, 0, −1, 10 000 000); `Cantidad` texto con ≤ 3 decimales y ≤ 9 999 999.999; `AjusteStock` motivo 5–200; `PermisoSubidaInput` solo JPG/PNG/WebP y ≤ 2 MB; `ConfirmarImagenInput` ruta ≤ 200; mensajes en español (FR-030)
- [x] T003 Implementar `packages/shared/src/catalog/schemas.ts` con zod hasta que pase T002
- [x] T004 [P] Crear `packages/shared/src/catalog/types.ts` con los DTOs del contrato (`Categoria`, `ProductoResumen`, `Producto`, `ImagenProducto`, `PermisoSubida`) y exportar `catalog/` desde `packages/shared/src/index.ts`
- [x] T005 [P] Añadir las 11 acciones nuevas (`CATEGORIA_CREADA`, `CATEGORIA_RENOMBRADA`, `CATEGORIA_ACTIVADA`, `CATEGORIA_DESACTIVADA`, `PRODUCTO_CREADO`, `PRODUCTO_ACTUALIZADO`, `PRODUCTO_DESACTIVADO`, `PRODUCTO_ACTIVADO`, `STOCK_AJUSTADO`, `IMAGEN_SUBIDA`, `IMAGEN_QUITADA`) a `packages/shared/src/audit/acciones.ts`
- [x] T006 [P] Ampliar `apps/api/src/modules/audit/domain/detalles-por-accion.spec.ts` (debe fallar) con el detalle válido e inválido de cada acción nueva: `STOCK_AJUSTADO { anterior, nuevo, motivo }`, `PRODUCTO_ACTUALIZADO { cambios }` (precio antes/después e `imagenPrincipal`), `IMAGEN_*` con `puestoId`, `productoId?` y `ruta`; objetos estrictos y rechazo de `uploadUrl` y `token` (FR-027)
- [x] T007 Añadir en `apps/api/src/modules/audit/domain/detalles-por-accion.ts` los esquemas de las 11 acciones hasta que pase T006
- [x] T008 Crear `apps/api/src/modules/catalog/infrastructure/schema.ts` (Drizzle: `categories`, `products`, `product_images` con sus `CHECK`, FK e índices de [data-model.md](data-model.md)) y exportarlo desde `apps/api/src/database/schema/index.ts`
- [x] T009 Generar la migración con `pnpm --filter api db:generate` (ADR-006) y completar a mano en el mismo archivo `supabase/migrations/<timestamp>_productos_inventario.sql`: `DROP`/`ADD` del `CHECK audit_log_action_valida` con las **40** acciones (copiar las 29 de `20261112034004_mercado_puestos.sql` y sumar las 11), RLS sin políticas en las tablas nuevas y el bloque de Storage dentro de `DO $$ … IF to_regclass('storage.buckets') IS NOT NULL` (bucket `mercado-imagenes` público, 2 MB, tres tipos MIME, `ON CONFLICT DO UPDATE`, sin políticas para `anon`/`authenticated`, con `COMMENT`)
- [x] T010 [P] Escribir `apps/api/test/catalog-esquema.e2e-spec.ts`: `CHECK` de precio, stock negativo, `POR_UNIDAD` con fracción, estado y modo; `UNIQUE` de nombre + presentación por puesto sin distinguir mayúsculas; 4.ª imagen y 2.ª principal rechazadas por la BD; formato de `path`; el `CHECK` de auditoría admite las 40 acciones y rechaza otra; la migración es aditiva (datos previos de puestos, tiendas y auditoría intactos, SC-009); idempotencia de `aplicarMigraciones` y bloque de Storage omitido en BD sin esquema `storage`
- [x] T011 Ajustar las pruebas existentes que fijen la lista o el número de acciones de auditoría o de tablas (`apps/api/test/esquema.e2e-spec.ts`, `market-esquema.e2e-spec.ts`, `auditoria.e2e-spec.ts` si aplica) sin debilitarlas

**Punto de control (revisión explícita)**: `pnpm test`, `pnpm --filter api test:e2e` y `pnpm build` en verde; revisar el SQL de la migración.

---

## Phase 2: Base común: Storage y módulo `catalog` (Bloque A)

**Propósito**: puerto de almacenamiento, doble en memoria, adaptador Supabase y esqueleto del módulo.

- [x] T012 [P] Escribir `apps/api/src/common/storage/ruta-imagen.spec.ts` (debe fallar): construir y validar `puestos/{puestoId}/productos/{productoId}/{uuid}.{ext}` y `puestos/{puestoId}/tienda/{uuid}.{ext}`; rechazo de `..`, `//`, mayúsculas en UUID, otro puesto, otro producto, extensión desconocida, longitud > 200; extensión derivada del MIME (RB-01, FR-015, FR-016)
- [x] T013 Implementar `apps/api/src/common/storage/ruta-imagen.ts` (funciones puras, sin dependencias) hasta que pase T012
- [x] T014 [P] Crear el puerto `apps/api/src/common/storage/almacen-imagenes.port.ts` (`firmarSubida`, `info`, `borrar`, `urlPublica`; token `ALMACEN_IMAGENES`) y el doble `almacen-memoria.ts` con `simularSubida(ruta, tipo, bytes)`, registro de borrados y fallo inyectable; con `almacen-memoria.spec.ts`
- [x] T015 [P] Añadir `ALMACEN_IMAGENES` (`supabase` | `memoria`, `memoria` por defecto salvo producción donde exige `supabase`) y `STORAGE_BUCKET` en `apps/api/src/config/env.schema.ts`, `apps/api/.env.example` y `env.schema.spec.ts`
- [x] T016 Añadir la dependencia `@supabase/storage-js` a `apps/api` y crear el adaptador `apps/api/src/common/storage/almacen-supabase.ts` (firma con `upsert: false`, `info`, borrado, URL pública; errores → `ErrorDominio('SERVICIO_NO_DISPONIBLE')`) con `almacen-supabase.spec.ts` sobre un cliente simulado
- [x] T017 Crear `apps/api/src/common/storage/storage.module.ts` que elija el adaptador por entorno y exportarlo
- [x] T018 Crear `apps/api/src/modules/catalog/catalog.module.ts` (importa `AuthModule`, `AuditModule`, `MarketModule`, `StorageModule`), `application/auditar.ts` (`AuditoriaCatalogo`, entidades `CATEGORIA` y `PRODUCTO`), registrar el módulo en `apps/api/src/app.module.ts` y exportar `AccesoPuestos` desde `MarketModule`
- [x] T019 [P] Ampliar `apps/api/test/arquitectura.spec.ts`: `catalog/domain` y `common/storage/ruta-imagen.ts` sin importar NestJS, Drizzle, Redis ni el SDK de Storage; `catalog` no importa repositorios ni tablas de `market`; los casos de uso de `catalog` obtienen puestos solo por `AccesoPuestos`
- [x] T020 [P] Crear `apps/api/src/modules/catalog/application/puesto-operable.ts` con su `puesto-operable.spec.ts` (debe fallar primero): un puesto no ACTIVO lanza `OPERACION_NO_PERMITIDA` con `details.regla = 'PUESTO_NO_ACTIVO'` (FR-010)
- [x] T021 [P] Crear los ayudantes de prueba `apps/api/test/catalogo-helpers.ts`: categorías, productos y puestos con comerciante, almacén en memoria y subida simulada

**Punto de control**: pruebas unitarias en verde; el módulo arranca (`/health/ready`).

---

## Phase 3: US1 — Categorías (P1) (Bloque A)

**Meta**: el admin crea, renombra, activa y desactiva categorías; el comerciante lista solo las activas.

**Prueba independiente**: [quickstart.md](quickstart.md) §3 pasos 1–2.

- [x] T022 [P] [US1] Escribir `apps/api/test/catalog-categorias.e2e-spec.ts` (debe fallar): crear (201 activa, auditoría `CATEGORIA_CREADA`), `NOMBRE_EN_USO` sin distinguir mayúsculas ni espacios, renombrar, activar, desactivar con su auditoría, `PATCH {}` → 400, comerciante lista solo activas, cliente y repartidor reciben 403 en todo, comerciante recibe 403 al crear o cambiar (FR-001, FR-002, FR-025)
- [x] T023 [US1] Crear el puerto `application/ports/categorias.repository.ts` y `infrastructure/drizzle-categorias.repository.ts` (mapeo del `UNIQUE` a `NOMBRE_EN_USO`)
- [x] T024 [US1] Crear los casos de uso de categorías en `application/categorias/categorias.use-cases.ts` (crear, listar según rol, editar; transacción + auditoría; un `PATCH` sin cambios → 200 sin auditoría)
- [x] T025 [US1] Crear `presentation/categories.controller.ts` (`GET`/`POST /categories`, `PATCH /categories/{id}`; `@Roles('ADMIN')` salvo el listado `ADMIN`/`COMERCIANTE`) y `presentation/dto.ts`; registrar en `catalog.module.ts`

**Punto de control**: T022 en verde.

---

## Phase 4: US2 — Productos (P1) (Bloque A)

**Meta**: el comerciante crea, edita, lista, desactiva y reactiva productos de sus puestos activos.

**Prueba independiente**: [quickstart.md](quickstart.md) §3 pasos 3–4 y 9.

- [x] T026 [P] [US2] Escribir `apps/api/src/modules/catalog/domain/producto.spec.ts` (debe fallar): normalización de espacios y mayúsculas para duplicados; `Cantidad` en milésimas enteras; `POR_UNIDAD` exige entero; rechazo de cambio del modo de venta; precio y stock en rango (FR-005, FR-008, FR-011)
- [x] T027 [US2] Implementar `domain/producto.ts` y `domain/cantidad.ts` (sin dependencias de framework) hasta que pase T026
- [x] T028 [P] [US2] Escribir `apps/api/test/catalog-productos.e2e-spec.ts` (debe fallar): crear (201 ACTIVO, auditoría `PRODUCTO_CREADO` con stock inicial); 400 con campo para precio 3.5/0/−1, modo desconocido, stock con fracción en `POR_UNIDAD`; `NOMBRE_EN_USO` con misma presentación y éxito con otra; categoría inactiva → 409 `CATEGORIA_INACTIVA`; editar precio (auditoría 350→380) y cambio de modo rechazado; desactivar/reactivar con auditoría, mismo estado → 200 sin auditoría; puesto SUSPENDIDO/INACTIVO → 409 `PUESTO_NO_ACTIVO` en escrituras y lectura permitida; lista con filtros de estado, categoría y búsqueda por nombre; producto de otro puesto → 404 `NO_ENCONTRADO`; categoría inactiva conserva productos existentes (FR-003 a FR-010)
- [x] T029 [US2] Crear el puerto `application/ports/productos.repository.ts` y `infrastructure/drizzle-productos.repository.ts`: `WHERE id AND stall_id`, bloqueo `FOR UPDATE` del producto, lista con imagen principal por unión lateral sin N+1
- [x] T030 [US2] Crear los casos de uso en `application/productos/productos.use-cases.ts` (crear, listar, ver, editar, cambiar estado): `AccesoPuestos.exigirPropio` con `tx` en escrituras, luego `puesto-operable`, categoría activa, transacción y auditoría
- [x] T031 [US2] Crear `presentation/me-products.controller.ts` con las seis rutas de producto bajo `/me/stalls/{stallId}/products` (`@Roles('COMERCIANTE')`, `ZodValidationPipe` antes de la propiedad, documentación OpenAPI) y ampliar `dto.ts`; registrar en `catalog.module.ts`

**Punto de control**: T022, T026 y T028 en verde.

---

## Phase 5: US4 — Ajuste de stock (P2) (Bloque A)

**Meta**: el comerciante fija el stock con motivo y queda auditado, también con peticiones simultáneas.

**Prueba independiente**: [quickstart.md](quickstart.md) §3 paso 5.

- [x] T032 [P] [US4] Escribir `apps/api/test/catalog-stock.e2e-spec.ts` (debe fallar): ajuste válido con auditoría `STOCK_AJUSTADO` anterior→nuevo→motivo; 400 por stock negativo, > 3 decimales, fuera de rango, fracción en `POR_UNIDAD`, motivo corto o vacío; mismo valor → 200 sin cambios ni auditoría; puesto no ACTIVO → 409; `"SC-010"` dos ajustes simultáneos dejan la cadena anterior→nuevo y el stock del último; `"FR-014"` ninguna operación de esta spec descuenta stock
- [x] T033 [US4] Crear el caso de uso `application/stock/ajustar-stock.use-case.ts` (`exigirPropio` con `tx`, bloqueo del producto, dominio, `UPDATE`, auditoría en la misma transacción) y la ruta `PUT /me/stalls/{stallId}/products/{productId}/stock` en `me-products.controller.ts`

**Punto de control (revisión explícita: inventario)**: T032 en verde; fin del **Bloque A**.

---

## Phase 6: US3 — Imágenes de producto y de tienda (P1) (Bloque B)

- [x] T034a Al **inicio del bloque B**: verificación mínima de la subida firmada contra Supabase real (script `apps/api/src/scripts/verificar-storage.ts` o curl): firmar, subir una imagen de prueba al bucket `mercado-imagenes`, comprobar `info`, leer por URL pública y borrar. Si la forma real difiere del doble en memoria o de `almacen-supabase.ts`, ajustarlos **antes** de seguir. Registrar el resultado en `docs/evidencias/003.md`

**Meta**: subida con URL firmada, confirmación verificada, hasta 3 imágenes con una principal, quitar con borrado del objeto e imagen de tienda con el mismo flujo.

**Prueba independiente**: [quickstart.md](quickstart.md) §3 pasos 6–7.

- [x] T034 [P] [US3] Escribir `apps/api/src/modules/catalog/domain/imagenes.spec.ts` (debe fallar): primera imagen principal; cuota de 3; designar otra principal deja exactamente una; al quitar la principal pasa la de menor posición; reutilización del hueco de posición (FR-017, FR-018)
- [x] T035 [US3] Implementar `domain/imagenes.ts` hasta que pase T034
- [x] T036 [P] [US3] Escribir `apps/api/test/catalog-imagenes.e2e-spec.ts` (debe fallar): permiso con tipo/tamaño válidos devuelve ruta bajo el puesto y producto; 400 por GIF, 2 097 153 B y cuerpo vacío sin emitir permiso; 409 `LIMITE_IMAGENES` con 3; confirmar (201, principal, `IMAGEN_SUBIDA`); repetir confirmación → 200 sin duplicar; **ruta de otro puesto, de otro producto o mal formada → 400 sin registrar** (SC-004); objeto inexistente → 400; objeto de tipo o tamaño real inválido → borrado y 400; confirmaciones simultáneas que superarían 3 → solo 3; cambiar principal; quitar con borrado del objeto y fallo del borrado que no impide desasociar; auditoría sin `uploadUrl` ni `token` (FR-027); Storage caído → 503 y el resto del producto sigue funcionando
- [x] T037 [US3] Crear el puerto `application/ports/imagenes.repository.ts` y `infrastructure/drizzle-imagenes.repository.ts` (bloqueo del producto, `UNIQUE(path)`, posición libre, principal)
- [x] T038 [US3] Crear los casos de uso en `application/imagenes/imagenes.use-cases.ts` (permiso, confirmar, marcar principal, quitar): `exigirPropio`, `puesto-operable`, producto del puesto, validación de ruta con `ruta-imagen`, `info` del almacén, transacción y auditoría
- [x] T039 [US3] Añadir las cuatro rutas de imagen de producto a `me-products.controller.ts`
- [x] T040 [P] [US3] Escribir `apps/api/test/market-tienda-imagen.e2e-spec.ts` (debe fallar): permiso, confirmar con reemplazo que borra la anterior, quitar, ruta de otro puesto → 400, puesto SUSPENDIDO → 409, `IMAGEN_SUBIDA`/`IMAGEN_QUITADA` con entidad `TIENDA`
- [x] T041 [US3] Crear `apps/api/src/modules/market/application/imagen-tienda/imagen-tienda.use-cases.ts`, añadir a `TiendasRepository` el método que fija `image_path` y las tres rutas a `me-stalls.controller.ts`; registrar en `market.module.ts` (importa `StorageModule`)

**Punto de control (revisión explícita: rutas de archivos)**: T036 y T040 en verde; primera verificación contra Storage real si hay entorno (research R4, riesgo).

---

## Phase 7: US5 — Aislamiento RB-01 en cada operación (P1) (Bloque B)

**Meta**: las 13 operaciones de comerciante de esta spec responden 403 idéntico ante puesto ajeno, inexistente, recién quitado o con id no UUID.

**Prueba independiente**: [quickstart.md](quickstart.md) §3 paso 8.

- [x] T042 [P] [US5] Escribir `apps/api/test/rb01-productos.e2e-spec.ts` (matriz con `"RB-01 …"` en el nombre): por cada operación (listar, crear, ver, editar, estado, stock, permiso de imagen, confirmar, principal, quitar, permiso de imagen de tienda, confirmar y quitar imagen de tienda) con puesto ajeno, inexistente, recién quitado y id no UUID → mismo 403 sin `details`, sin cambios y un `ACCESO_DENEGADO` por intento sin datos del puesto ajeno (SC-001, FR-022)
- [x] T043 [US5] Añadir a la matriz: cuerpo inválido con puesto ajeno → 400, no 403 (FR-024); producto de otro puesto bajo un puesto propio → 404 **exactamente igual** al de un producto inexistente: mismo código, mismo cuerpo (comparado campo a campo) y mismas cabeceras relevantes (`content-type`, `content-length`, `www-authenticate` si existe) (FR-023); ruta de imagen de otro puesto en confirmación; sesión de comerciante tras quitarle el puesto → 403 en la siguiente petición; cuenta suspendida o pendiente sin sesión válida (research R2)
- [x] T044 [P] [US5] Ampliar `apps/api/test/permisos.e2e-spec.ts` y `rutas-declaradas.e2e-spec.ts` con las 16 operaciones: CLIENTE, REPARTIDOR y ADMIN reciben 403 en las de comerciante; COMERCIANTE y otros 403 en las de admin; toda ruta nueva declara su rol (SC-002)
- [x] T045 [US5] Corregir cualquier fuga encontrada por T042–T044 en los casos de uso (sin tocar las pruebas) hasta dejar la matriz en verde

**Punto de control (revisión explícita: permisos)**: T042–T044 en verde.

---

## Phase 8: Datos de prueba y compatibilidad (Bloque B)

**Propósito**: semilla local con nombres realistas y verificación de compatibilidad con producción.

- [x] T046 [P] Escribir `apps/api/test/seed-catalogo.e2e-spec.ts` (debe fallar): la semilla crea las categorías Frutas, Verduras, Tubérculos y Abarrotes y productos en FRU-01 y FRU-02 ("Plátano de seda" y "Limón sutil" por kilo; "Palta fuerte" y "Piña golden" por unidad), es idempotente y se niega a ejecutarse contra una BD no local
- [x] T047 Crear `apps/api/src/scripts/sembrar-catalogo.ts` y `seed-catalogo-local.ts` (mismo patrón que `sembrar-mercado.ts` y `seed-mercado-local.ts`) y el script `db:seed:catalogo` en `apps/api/package.json`; enlazarlo desde `pnpm dev` si `seed-mercado-local` ya lo está
- [x] T048a [P] Anotar en `docs/` (pendientes) que las subidas firmadas que no se confirman dejan objetos huérfanos en el bucket; su limpieza queda diferida a la convergencia del 28-nov
- [x] T048 [P] Actualizar `docs/00-ficha-maestra/plan-30-dias.md` y `CLAUDE.md` (carpeta `catalog`, comando de semilla, numeración: 003 = productos + inventario) y `apps/api/.env.example`

**Punto de control**: fin del **Bloque B**; `pnpm test`, `pnpm --filter api test:e2e`, `pnpm lint` y `pnpm build` en verde.

---

## Phase 9: Pantallas web (Bloque C)

**Propósito**: pantallas móviles de 360 a 412 px. Antes de empezar, leer `apps/web/AGENTS.md` y la guía de Next 16 en `node_modules/next/dist/docs/`.

- [x] T049 Leer `apps/web/AGENTS.md` y la guía pertinente de Next 16 y anotar en `plan.md` (Notas) cualquier cambio incompatible que afecte a las pantallas
- [x] T050 [P] Crear `apps/web/src/lib/catalogo/api.ts` (cliente tipado de las 16 operaciones con los tipos de `@mercado/shared`, errores uniformes) siguiendo `apps/web/src/lib/market/api.ts`
- [x] T051 [P] [US3] Crear `apps/web/src/lib/imagenes/comprimir.ts`: reduce a lado máximo 1280 px y exporta WebP (calidad 0,8 → 0,5), con aviso si supera 2 MB, y `subir.ts` que hace el `PUT` con `FormData` a la URL firmada
- [x] T052 [P] [US1] Crear `apps/web/src/app/(admin)/admin/categorias/page.tsx` (lista, crear, renombrar, activar y desactivar) y el enlace en `components/nav-rol.tsx`
- [x] T053 [P] [US2] Crear `apps/web/src/components/catalogo/` (`ProductoForm`, `MiniaturaProducto` con marcador genérico, `PrecioInput` en soles con conversión a céntimos)
- [x] T054 [US2] Crear `apps/web/src/app/(comerciante)/mi-puesto/[id]/productos/page.tsx` (lista con filtros, búsqueda, miniatura, stock y estado) y enlazarla desde `mi-puesto/[id]/page.tsx`
- [x] T055 [US2] Crear `.../productos/nuevo/page.tsx` y `.../productos/[productId]/page.tsx` (editar datos, activar o desactivar; mensajes del 409 `PUESTO_NO_ACTIVO` y 400 por campo)
- [x] T056 [US3] Crear `components/catalogo/SelectorImagen.tsx` y la sección de imágenes de `[productId]/page.tsx` (hasta 3, principal, quitar, progreso, errores de tipo o tamaño)
- [x] T057 [US4] Crear `components/catalogo/AjusteStock.tsx` y su sección en `[productId]/page.tsx` (cantidad con unidad según el modo de venta, motivo obligatorio)
- [x] T058 [US3] Añadir el control de imagen a la pantalla de tienda existente (`apps/web/src/app/(comerciante)/mi-puesto/[id]/page.tsx` o su componente de tienda en `components/market/`) con marcador genérico
- [x] T059 Revisar a mano las pantallas nuevas a 360, 375 y 412 px sin desplazamiento horizontal (SC-008) y registrar el resultado en `docs/evidencias/003.md`

**Punto de control**: `pnpm lint` y `pnpm build` en verde.

---

## Phase 10: Camino crítico, cierre y evidencia (Bloque C)

- [x] T060 [P] Escribir `apps/web/e2e/producto-con-imagen.spec.ts` (Playwright, 375 px): el comerciante entra, crea un producto, sube una foto (el `PUT` a la URL firmada se intercepta con `page.route` y el almacén en memoria da el objeto por existente), y lo ve con su miniatura como principal en la lista de su puesto; sin desplazamiento horizontal
- [x] T061 Ejecutar la guía [quickstart.md](quickstart.md) §2 a §4 completa y corregir lo que falle (si el código y la spec difieren, se corrige primero la spec) — **cubierto por la integración** (decisión del usuario, 2026-11-14): §2 por la suite y §4 por el e2e; el recorrido manual de §3 no se hizo a mano, lo cubren `catalog-*.e2e-spec.ts` y `rb01-productos.e2e-spec.ts`
- [ ] T062 Verificación con Supabase real ([quickstart.md](quickstart.md) §5): `supabase db push`, bucket y ausencia de políticas, flujo completo con el despliegue, datos previos intactos (SC-009); la subida firmada ya se verificó en T034a; registrar el resultado
- [ ] T063 `/speckit-analyze` sin problemas críticos y `/speckit-converge`; `pnpm format:check`, `pnpm lint`, `pnpm test`, `pnpm --filter api test:e2e`, `pnpm test:web:e2e` y `pnpm build` en verde
- [ ] T064 Escribir `docs/evidencias/003.md` (criterios SC-001 a SC-010 comprobados uno por uno, matriz RB-01, capturas a 375 px, resultado de Storage real) y actualizar el estado de la spec a Aprobada
- [ ] T065 Abrir el PR `003-productos-inventario` con commits convencionales `feat(003): …`, esperar CI en verde, fusionar, desplegar y comprobar `GET /health/ready` y el flujo en la URL pública

---

## Dependencias y orden

- Fase 1 → Fase 2 → Fases 3 a 5 (US1 antes que US2; US4 después de US2) → Fase 6 (necesita US2 y Storage de la fase 2) → Fase 7 (necesita todas las rutas) → Fase 8 → Fases 9 y 10.
- US1 y la base de Storage (T012–T017) son independientes entre sí tras la fase 1; las tareas `[P]` de una misma fase tocan archivos distintos.
- La fase 9 puede empezar con T050–T052 tras la fase 3, pero se revisa una vez cerrada la fase 8.

## Paralelismo

- Fase 1: T001, T002, T004, T005, T006 y T010 a la vez; luego T003, T007, T008.
- Fase 2: T012, T014, T015, T019, T020 y T021 a la vez.
- Fase 6: T034, T036 y T040 (pruebas) a la vez antes de su código.

## Estrategia de implementación

1. **MVP**: fases 1 a 4 (categorías y productos por API) ya permiten gestionar un catálogo sin imágenes.
2. Añadir stock (fase 5) y después imágenes (fase 6); cerrar RB-01 (fase 7) antes de construir pantallas, para que la web consuma una API ya blindada.
3. Una fase cada vez, deteniéndose a revisión al final de cada una (CLAUDE.md).
