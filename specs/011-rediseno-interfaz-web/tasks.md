---
description: 'Tareas de la spec 011: rediseño de la interfaz web y mejoras de apoyo'
---

# Tareas: Rediseño de la interfaz web y mejoras de apoyo

**Entrada**: `specs/011-rediseno-interfaz-web/` (plan.md, spec.md, research.md, data-model.md, contracts/openapi.yaml, quickstart.md)

**Requisitos previos**: plan.md y spec.md aprobados por el usuario (decisiones del 2026-12-04: reutilizar `stores.name`, cursor conservado, imágenes aportadas por el usuario, B7 manual).

**Pruebas**: obligatorias (principio XI). Cada fase añade las suyas; las de reglas llevan su id (`"RB-03 …"`). **Ninguna prueba existente se debilita, salta ni borra**; solo se actualizan selectores a roles accesibles o `data-testid` y el conteo de acciones de auditoría (70 → 71).

**Organización**: las fases A–E del plan se corresponden con las fases de este archivo. **Al terminar cada fase: lint, typecheck, unitarias, integración y e2e en verde, un commit `feat(011): …`, resumen al usuario y esperar su revisión** (CLAUDE.md). Cada fase deja la rama lista para un PR parcial.

## Formato: `[ID] [P?] [Historia] Descripción con ruta`

- **[P]**: se puede hacer en paralelo (archivos distintos, sin dependencia pendiente).
- **[USn]**: historia de la spec: US1 cabecera/inicio/catálogo (P1) · US2 carrito y entrega (P2) · US3 ticket y detalle (P2) · US4 Mis pedidos (P2) · US5 vendedor/repartidor/admin (P3).
- Rutas relativas a la raíz del repo. `apps/web/src/` se abrevia `web/` y `apps/api/src/` se abrevia `api/` solo en las rutas de esta lista.

## Convenciones de entorno (CLAUDE.md y memoria)

- PowerShell 5.1: sin `&&`; no editar archivos con `Get-Content/Set-Content` (UTF-8): usar la herramienta de edición.
- Los e2e de la API (`pnpm --filter api test:e2e`) son largos: ejecutarlos en segundo plano. `pnpm dev` deja procesos vivos: cerrarlos antes de las pruebas.
- Antes de tocar `apps/web`, leer `apps/web/AGENTS.md` y la guía correspondiente en `node_modules/next/dist/docs/` (Next.js 16).

---

## Fase 1: Preparación

- [x] T001 Leer `apps/web/AGENTS.md` y las guías de `apps/web/node_modules/next/dist/docs/` sobre `next/font`, `next/image`, `redirects` y layouts; anotar en `specs/011-rediseno-interfaz-web/research.md` (sección D-10) cualquier diferencia con lo planeado.
- [x] T002 Confirmar línea base en verde antes de cambiar nada: `pnpm lint`, `pnpm --filter @mercado/shared build`, `pnpm --filter web typecheck`, `pnpm test`, `pnpm --filter api test:e2e` (segundo plano) y `pnpm test:web:e2e`; guardar los conteos de pruebas en `docs/evidencias/011.md` (borrador) para comparar al final.
- [x] T003 [P] Listar las importaciones de `apps/web/src/components/ui/ui.tsx` (`grep`) y registrar en `docs/evidencias/011.md` qué exporta hoy (`Alerta`, `Cargando`, `EstadoVacio`, …) para reexportarlo sin romper pantallas.
- [x] T004 [P] Comprobar si los límites actuales `LIMITE_PAGINA_DEFECTO` / `LIMITE_PAGINA_MAXIMO` en `packages/shared/src/orders/enums.ts` son 20 y 50 (verificado: el máximo actual es 50). **Se conserva 50, no se cambia**; spec y contrato ya usan 50. Solo confirmar que la prueba existente fija 50.

---

## Fase 2: Fundamentos — plan «Fase A» (bloquea todo lo demás)

**Meta**: backend B1–B6 y el sistema visual base (tokens + componentes + helper de estados). Sin esto no se empieza ninguna pantalla.

### 2.1 Migración y esquema (B1, B2, B3, B5, B6)

- [x] T005 Actualizar los esquemas Drizzle: `orders.code` en `apps/api/src/modules/orders/infrastructure/schema.ts` (texto, UNIQUE `orders_code_uidx`, CHECK `orders_code_formato` `^AYM-[2-9A-HJKMNP-TV-Z]{6}$`); `sub_orders.stall_sector_name`, `accepted_at`, `ready_at`, `picked_up_at`, `delivered_at` con CHECK de coherencia temporal; en `apps/api/src/modules/catalog/infrastructure/schema.ts`, `categories.slug` (UNIQUE, CHECK de formato), `image_url`, `sort_order` e índice `categories_orden_idx`.
- [x] T006 Generar la migración base con `pnpm --filter api db:generate` (carpeta `supabase/migrations/<timestamp>_rediseno_interfaz.sql`; renombrar si Drizzle usa otro sufijo) y revisar que solo contenga las columnas, índices y CHECK de T005.
- [x] T007 En el mismo archivo, añadir a mano el **backfill de categorías**: normalizar nombres ("Mayúscula inicial"), calcular `slug` con `normalizar_busqueda`, `image_url = '/images/categorias/' || slug || '.jpg'`, `sort_order` 10, 20, 30…, y luego `NOT NULL`/`UNIQUE`. Idempotente (`IF NOT EXISTS`, `WHERE … IS NULL`).
- [x] T008 En el mismo archivo, añadir las funciones nuevas: `subtotal_linea(precio int, qty numeric)` (IMMUTABLE, `greatest(1, round(precio*qty))::int`), `generar_codigo_pedido()` (alfabeto de 30 símbolos, `gen_random_bytes`) y `cotizar_pedido(p_items jsonb, p_envio_cents bigint)` (STABLE, **sin `FOR UPDATE` ni escritura**, mismas reglas y errores `VALIDACION`/`PRODUCTO_NO_DISPONIBLE`/`STOCK_INSUFICIENTE` que `crear_pedido`, devuelve puestos con `stall`, `itemCount`, `subtotalCents`, envío y total).
- [x] T009 En el mismo archivo, **reemplazar `crear_pedido`** copiando íntegro el cuerpo vigente de `supabase/migrations/20261129232804_repartidor_entrega.sql` y cambiando SOLO: usar `subtotal_linea`; insertar `orders.code` con reintento (máx. 5) ante `unique_violation`; copiar `stall_sector_name` desde `v_puestos_publicos.sector_name`; añadir `codigo` a los `details` de `PEDIDO_CREADO`. Conservar el advisory lock, el `FOR UPDATE` por id y el resto.
- [x] T010 En el mismo archivo, **reemplazar `cambiar_estado_subpedido`, `recoger_subpedido` y `entregar_pedido`** (cuerpos de la migración 009) añadiendo solo `accepted_at`, `ready_at`, `picked_up_at` y `delivered_at` con `now()` (si PENDIENTE pasa directo a LISTO, `accepted_at` queda NULL; `entregar_pedido` fija `delivered_at` en los subpedidos que pasan a ENTREGADO).
- [x] T011 En el mismo archivo: **backfill de `orders.code`** (añadir nullable → generar con reintento por `created_at, id` → `SET NOT NULL` + `UNIQUE` + CHECK), **backfill de `sub_orders.stall_sector_name`** desde `v_puestos_publicos` y **backfill de tiempos** desde `audit_log` (`SUBPEDIDO_ACEPTADO/LISTO/RECOGIDO/ENTREGADO` por `entity_id` del subpedido y `PEDIDO_ENTREGADO` por pedido, `MIN(occurred_at)`; sin evento → NULL).
- [x] T012 En el mismo archivo, **redefinir `audit_log_action_valida` con la lista completa** (las 70 actuales en el mismo orden + `CATEGORIA_EDITADA` = 71). Actualizar la lista y el conteo en `packages/shared/src/audit/` y en las pruebas que cuentan acciones (`apps/api/test/auditoria.e2e-spec.ts`, `apps/api/test/esquema.e2e-spec.ts`, `apps/api/test/pagos-esquema.e2e-spec.ts` si aplica) de 70 a 71.
- [x] T013 Aplicar la migración en la BD local (`pnpm --filter api` script de migración local / `pnpm dev` la aplica) y verificar con `psql`/script que las funciones existen y que no queda ningún `orders.code` NULL; documentar el comando usado en `docs/evidencias/011.md`.

### 2.2 Contratos compartidos (`packages/shared`)

- [x] T014 [P] Generador/validador puro del código en `apps/api/src/modules/orders/domain/codigo-pedido.ts` (alfabeto, `CODIGO_PEDIDO_REGEX`, `esCodigoPedido`, `normalizarCodigoBusqueda("aym-ab12cd"→"AYM-AB12CD")`, `generarCodigoPedido(azar)` inyectable) con `codigo-pedido.spec.ts`: formato, 10 000 códigos sin 0/O/1/I/L/U, normalización, rechazo de entradas inválidas. Sin NestJS ni BD en `domain/`.
- [x] T015 [P] `packages/shared/src/formato/` con `formatearMoneda(centimos)` → `S/ 9.50` y `formatearFecha(iso)` → `4 dic. 2026, 5:12 p. m.` (`Intl` es-PE, zona `America/Lima`, espacios normalizados) y `formato.spec.ts` (redondeo, 0, miles, medianoche, mediodía, fin de año); reexportar desde `apps/web/src/lib/formato.ts` sin romper sus usos actuales.
- [x] T016 [P] `packages/shared/src/estado-visible/` con `estadoVisible()` según la matriz de `data-model.md` (precedencia 1–11, sufijo " · reembolso parcial", "En camino" para el pedido con subpedido `RECOGIDO`, combinación imposible → "Estado no disponible" sin lanzar) y `estado-visible.spec.ts` que recorre **todas** las combinaciones (5 estados de pedido × 7 de pago; 7 de subpedido × 7 de pago) comprobando etiqueta, tono y `terminal`.
- [x] T017 [P] Esquemas y tipos en `packages/shared`: `orders/` (`code` en `Pedido*`, `times` y `stall.sectorName` en subpedidos, `sandbox` en el detalle, `cotizarInputSchema`, `Cotizacion`, filtro `code` del admin); `catalog/` (`slug`, `imageUrl`, `order` en `Categoria`, `edicionCategoriaSchema` con `imageUrl|null`, `order`, `slug`); `marketplace/` (`orden`, `categoria`, `total` en `PaginaProductos`, `TiendaResumen.sectorName`, `CategoriaPublica` con `slug/imageUrl/order`). Specs de los esquemas nuevos (400 por `orden` desconocido, `categoria` mal formada, `limit` fuera de rango, `imageUrl` inválida).
- [x] T018 Compilar `pnpm --filter @mercado/shared build` y corregir los errores de tipos que aparezcan en `apps/api` y `apps/web` por los tipos nuevos (campos opcionales hasta migrar cada consumidor).

### 2.3 API (B1–B6)

- [x] T019 B1: en `apps/api/src/modules/orders/infrastructure/drizzle-pedidos.repository.ts` y los DTO de `presentation/dto.ts`, devolver `code` en **toda** respuesta de pedido (cliente, comerciante, admin, repartidor, pago) y filtrar `GET /orders?code=` (solo ADMIN; normaliza con `normalizarCodigoBusqueda`; acepta exacto o prefijo/parcial de 3+ caracteres) en `presentation/orders.controller.ts`.
- [x] T020 B2: en `apps/api/src/modules/catalog/` (`drizzle-categorias.repository.ts`, `categorias.use-cases.ts`, `presentation/categories.controller.ts`, `dto.ts`) devolver `slug`, `imageUrl`, `order`; ordenar el listado público y el de admin por `sort_order, name, id`; permitir al ADMIN editar `imageUrl`, `order` y `slug` (409 si el slug o nombre se repite); normalizar nombres al crear/renombrar; auditar `CATEGORIA_EDITADA` con `campos`; confirmar que `@InvalidaCatalogo()` ya vacía la caché.
- [x] T021 B3: en `apps/api/src/modules/market/` (vista pública / respuestas de tienda) y `catalog`/`orders` (resúmenes de producto, carrito y pedido) devolver `store: { stallId, code, name, sectorName }` (nombre de tienda = nombre comercial). **No** crear columna, ruta ni acción nueva. Añadir el helper `nombrePuesto(store)` (vacío o igual al código → "Puesto <código>") en `packages/shared` con su spec, para que web y API lo compartan.
- [x] T022 B4 (dominio): ampliar `apps/api/src/modules/catalog/domain/cursor.ts` con el cursor compuesto `{ o, v, i }` (conservando la decodificación del `{ n, i }` antiguo solo con `orden=nombre`) y su `cursor.spec.ts` (los 4 órdenes, cursor de otro orden → inválido, manipulado/truncado → `null`, compatibilidad del antiguo).
- [x] T023 B4 (repositorio y caso de uso): en `drizzle-marketplace.repository.ts` y `marketplace.use-cases.ts` aplicar `orden` (default `nombre`) con keyset estable (`search_name|price_cents|created_at` + `id`), filtro `categoria` por slug (con `categoryId`; ambos distintos → 400; slug inexistente → vacío con `total: 0`) y `total` = `count(*)` con `q` + categoría (+ puesto en la ruta de tienda), guardado con `CatalogoCache` bajo `cat:total:<puesto|*>:<categoria|*>:<q normalizado>` (TTL 60 s, indexada en `cat:keys`; sin Redis cuenta en PostgreSQL).
- [x] T024 B4 (HTTP): en `presentation/marketplace.controller.ts` aceptar `orden` y `categoria` con los esquemas de T017 (400 en parámetro inválido) y canonicalizar la URL (parámetros ordenados) antes de formar la clave en `apps/api/src/common/http/cache-publica.ts` (actualizar `cache-publica.spec.ts` sin debilitarlo).
- [x] T025 B5: `apps/api/src/modules/orders/application/pedidos/cotizar.use-case.ts` (llama a `cotizar_pedido` con `ENVIO_TARIFA_FIJA`, traduce errores como la creación), puerto/repositorio en `ports/` y `drizzle-pedidos.repository.ts`, y `POST /orders/cotizar` en `orders.controller.ts` (solo CLIENTE, límite por usuario clave `cotizar` 30/min con el mecanismo existente, sin `Idempotency-Key`, OpenAPI con `ApiResponse` 400/401/403/409/429). Registrar en `orders.module.ts`.
- [x] T026 B6: exponer `times` por subpedido en las respuestas de detalle del cliente (`GET /me/orders/:id`), comerciante y admin, y `sandbox` (según la configuración de Mercado Pago del servidor, sin inferirlo en la web). El máximo de página se conserva en 50 (T004); no se modifica.
- [x] T027 Actualizar los consumidores del cursor para que sigan funcionando sin cambios de comportamiento y comprobar que **no** hace falta tocarlos: `apps/api/src/modules/ai`, `apps/web/src/lib/marketplace/api.ts`, `tests/load/*.js`; dejar constancia en `docs/evidencias/011.md`.
- [x] T028 Actualizar el seed (`apps/api/src/scripts/sembrar-catalogo.ts`, `sembrar-pedidos.ts`) para asignar `slug`, `image_url` y `sort_order` a las categorías y dar a algunos puestos un nombre de tienda distinto del código; verificar `pnpm dev:seed-catalog` y `pnpm dev:seed-orders`.
- [x] T029 Actualizar `docs/arquitectura/` y el ADR/`docs/cache.md` con: clave `cat:total:*`, orden y cursor compuesto, y la frontera `crear_pedido` ↔ `v_puestos_publicos` (sector).

### 2.4 Pruebas de integración de la API (Fase A)

- [x] T030 [P] `apps/api/test/pedidos-codigo.e2e-spec.ts`: `"B1 código único y con formato"` (50 pedidos, todos `AYM-` + 6 símbolos válidos), `"B1 backfill"` (pedido previo sin código recibe uno en la migración), `"B1 colisión"` (forzar choque con un código existente y comprobar el reintento), concurrencia (20 creaciones paralelas sin códigos repetidos) y búsqueda admin por código exacto/parcial/minúsculas; un CLIENTE no puede usar el filtro (403).
- [x] T031 [P] `apps/api/test/catalog-orden-total.e2e-spec.ts`: filtro por `categoria` (slug) y `categoryId`, búsqueda con tildes y mayúsculas (`PLÁTANO` = `platano`), los 4 órdenes, `total` correcto con y sin filtros, recorrido completo por cursor **sin repetidos ni saltos** con precios y fechas iguales, cursor antiguo válido con `orden=nombre`, cursor de otro orden → 400, `orden`/`categoria`/`limit` inválidos → 400, categoría inexistente → `total: 0`, `X-Cache` HIT/MISS con la URL canónica y sin Redis (caché apagada) mismo resultado.
- [x] T032 [P] `apps/api/test/pedidos-cotizar.e2e-spec.ts`: `"B5 cotizar.total == total del pedido creado"` (kilos fraccionarios, redondeo mínimo 1 céntimo, 3 puestos, envío fijo), cotizar **no cambia el stock** ni crea pedidos/auditoría, errores iguales a la creación (producto inactivo, sin stock, cantidad inválida), 401/403 (no CLIENTE), límite por usuario → 429, aislamiento entre usuarios.
- [x] T033 [P] `apps/api/test/catalog-categorias-v2.e2e-spec.ts`: listado ordenado por `order`, nombres normalizados sin duplicados, ADMIN edita `imageUrl`/`order`/`slug` (409 por duplicado), COMERCIANTE/CLIENTE → 403, auditoría `CATEGORIA_EDITADA`, el catálogo público refleja el cambio de inmediato (caché invalidada).
- [x] T034 [P] `apps/api/test/pedidos-tiempos.e2e-spec.ts`: `times` por transición (ACEPTAR, LISTO directo con `acceptedAt` nulo, RECOGER, ENTREGAR), respuestas con `store.name` y `store.sectorName`, copia fija del sector tras renombrar el puesto, backfill desde `audit_log` y NULL si no hay evento; el comerciante dueño ve sus tiempos y uno ajeno recibe 404 idéntico (RB-01).
- [x] T035 Ejecutar en segundo plano toda la suite `pnpm --filter api test:e2e` y `pnpm test`; corregir regresiones **en el código nuevo**, nunca en las pruebas antiguas (salvo el conteo 70→71). Confirmar `rutas-declaradas` con `contracts/openapi.yaml`.

### 2.5 Tokens y componentes base (web)

- [x] T036 Reescribir el bloque `@theme` de `apps/web/src/app/globals.css` con los tokens D1 de `research.md` D-10 (navy, primario, primario-hover, primario-claro, fondo, superficie, borde, texto-sec, éxito, aviso/aviso-fondo, peligro; radios 10/16/24; sombras suaves) **conservando los nombres de variable actuales** para no romper pantallas no migradas; añadir `@media print` que oculta todo salvo `[data-ticket]`; foco visible global.
- [x] T037 `apps/web/src/app/layout.tsx`: cambiar Inter por Manrope (`next/font/google`, pesos 400/500/700/800, variable `--font-manrope`), `themeColor` navy, `tabular-nums` para precios en el tema.
- [x] T038 [P] `apps/web/src/components/ui/iconos.tsx`: iconos SVG en línea (tienda, carrito, usuario, menú, cerrar, buscar, flechas, check, candado, ojo/ojo-tachado, basura, imprimir, camión, escudo, reloj) con `aria-hidden` por defecto y prop `titulo` para `aria-label`. Sin dependencias nuevas.
- [x] T039 [P] Dividir `apps/web/src/components/ui/ui.tsx` en archivos por componente y reexportarlos desde `components/ui/index.ts` (y mantener `ui.tsx` reexportando) sin cambiar su API: `Button` (primario, secundario, fantasma, peligro; tamaños; `cargando`), `Card`, `EmptyState`, `Skeleton`, `Alerta`.
- [x] T040 [P] `components/ui/estado-badge.tsx` (usa `estadoVisible` de `@mercado/shared`, `data-testid="etiqueta-estado"`, color+icono+texto, nunca solo color), `price-tag.tsx` (`formatearMoneda`, `tabular-nums`, unidad `/kg` `/unidad`), `quantity-stepper.tsx` (botones ±, paso 1 o 0.25 según modo de venta, límites, `aria-label`, teclado), `modal-confirmar.tsx` (`<dialog>`/foco atrapado, Escape, devuelve el foco), `stepper.tsx` (pasos, hora opcional, paso actual `aria-current`, estados cancelado/rechazado) y `ticket.tsx` (tarjeta navy con muescas, línea punteada, `data-ticket`, slot de PIN).
- [x] T041 [P] `components/ui/imagen-con-fallback.tsx` (`next/image` con `sizes`, `onError` → color + icono, `alt` obligatorio) y `lib/nombre-puesto.ts` que reexporta `nombrePuesto` de T021.
- [x] T042 Sustituir las insignias de estado antiguas (`components/pedidos/insignia-estado-pedido.tsx`, `components/pagos/insignia-estado-pago.tsx`, `components/market/insignia-estado.tsx` solo si muestran estados de pedido) por `EstadoBadge` en **una** etiqueta por pedido, sin tocar flujos; actualizar los e2e afectados a `data-testid`/roles.
- [x] T043 Página interna de verificación visual `apps/web/src/app/(publico)/ui-kit/page.tsx` protegida para desarrollo (`notFound()` si `NODE_ENV === 'production'`) que muestra todos los componentes en sus estados, para las capturas y la revisión de contraste.

### Punto de control de la Fase A

- [x] T044 Ejecutar `pnpm lint`, `pnpm --filter @mercado/shared build`, `pnpm --filter web typecheck`, `pnpm test`, `pnpm --filter api test:e2e` (segundo plano) y `pnpm test:web:e2e`; todo verde. Commit `feat(011): código de pedido, categorías con slug, cotizar, tiempos y componentes base`. **Detenerse, resumir al usuario y esperar su revisión** (cambia inventario/pedidos: revisión explícita obligatoria).

---

## Fase 3: Historia 1 — Cabecera, Inicio y Catálogo (P1) — plan «Fase B»

**Meta**: navegar con una sola barra y encontrar/agregar un producto en < 3 clics.

**Prueba independiente**: invitado, desde `/`, llega por categoría o búsqueda a un producto y lo agrega al carrito en < 3 clics (e2e T058).

- [x] T045 [US1] `apps/web/src/components/layout/cabecera-global.tsx` (sticky, `backdrop-blur`, borde inferior, logo a la izquierda, píldoras Inicio/Catálogo/Carrito con contador rojo/Mis pedidos, activa en `primario-claro`, `aria-current="page"`, `data-testid` `cabecera`, `nav-catalogo`, `carrito-contador`), `menu-cuenta.tsx` (desplegable Mi perfil/Salir con teclado y Escape; invitados: Ingresar/Crear cuenta) y `drawer-movil.tsx` (≤ 768 px: logo + carrito + hamburguesa, panel con foco atrapado). Contador desde `lib/carrito/use-carrito.ts`.
- [x] T046 [US1] Reemplazar `NavRol` y `BotonVolver` en `apps/web/src/app/layout.tsx` por la cabecera global (respetando los enlaces por rol de `components/nav-rol.tsx` y `components/acceso.tsx`: vendedor, repartidor y admin ven sus accesos en el mismo menú) y eliminar el banner de ilustración `components/marca/banner-rol.tsx` de todos los layouts; añadir `components/layout/pie-de-pagina.tsx` (logo, enlaces, "Hecho en Ayacucho", créditos de fotos).
- [x] T047 [US1] Redirecciones en `apps/web/next.config.ts` (`/tiendas → /catalogo`, `/buscar → /catalogo` conservando `q`/`categoria` cuando se pueda) y actualizar los enlaces internos que apuntaban a `/buscar` y "Tiendas" (`rg "/buscar|Tiendas" apps/web/src`).
- [x] T048 [P] [US1] `lib/marketplace/api.ts`: añadir `orden`, `categoria` y `total` a `buscarProductos`/`listarCategoriasPublicas` y el tipo `PaginaProductos`; mantener el cursor. Hook `lib/catalogo/use-catalogo.ts` que sincroniza `categoria`, `q` y `orden` con la URL (`useSearchParams`/`router.replace`), reinicia el cursor al cambiar un filtro y acumula páginas en "Cargar más" sin duplicados.
- [x] T049 [P] [US1] `components/inicio/hero-carrusel.tsx`: 3 imágenes de `/images/hero/hero-{1,2,3}.jpg` con `next/image` (`priority` solo la primera, `sizes`), degradado oscuro, título y subtítulo exactos de la spec (sección «Textos y valores definidos por el usuario»), autoplay 6 s que se apaga con `prefers-reduced-motion`, al enfocar o con botón Pausa; flechas, puntos (`role="tablist"`), `aria-roledescription="carrusel"`, teclado (←/→), `aria-live` solo cuando está en pausa; imagen que falla → fondo navy + icono. Contenedor redondeado 24 px.
- [x] T050 [P] [US1] `components/inicio/buscador-hero.tsx` (buscador grande → `/catalogo?q=`), `beneficios.tsx` (3 beneficios con icono), `categorias-circulos.tsx` (círculos con imagen y fallback, scroll horizontal en móvil, "Ver todo"), `recien-llegados.tsx` (8 productos con `orden=recientes`) y `como-funciona.tsx` (3 pasos). Textos definidos por el usuario en la spec («Textos y valores definidos por el usuario»). Todo lo estático como componente de servidor; solo carrusel, buscador y listados como cliente.
- [x] T051 [US1] Reescribir `apps/web/src/app/page.tsx` con las secciones de T049–T050 en el orden de la spec, estados de carga (`Skeleton`), vacío y error (`Alerta` + reintentar); conservar el saludo/"Continuar" de la sesión autenticada y el asistente de IA existente.
- [x] T052 [P] [US1] `components/catalogo/tarjeta-producto.tsx` (imagen 1:1 `object-cover`, etiqueta de categoría, nombre, "Puesto <código> · <nombre>" con icono tienda vía `nombrePuesto`, `PriceTag` grande con `/kg` o `/unidad`, "Agregar" → `QuantityStepper` si ya está en el carrito, "Agotado" deshabilitado, `data-testid="tarjeta-producto"`), `filtro-categorias-lateral.tsx` (columna sticky con círculo+nombre y activa resaltada; chips horizontales en móvil), `barra-orden.tsx` (título de la categoría, "N productos", `<select>` "Ordenar por" con `data-testid="ordenar-por"`) y `grilla-productos.tsx` (4/3/2 columnas, esqueletos, vacío, error, "Cargar más").
- [x] T053 [US1] `apps/web/src/app/(publico)/catalogo/page.tsx`: franja `primario-claro` con "Catálogo de productos" + buscador, composición de T052, estado en la URL con `Suspense` y metadatos; retirar la antigua `buscar/page.tsx` (queda la redirección) y migrar `tienda/[stallId]` para usar `tarjeta-producto`/`nombrePuesto` sin cambiar su comportamiento.
- [x] T054 [P] [US1] `docs/creditos-imagenes.md` con las imágenes que el usuario aporte (archivo, autor, fuente, licencia) y enlace desde el pie; **no descargar nada**: si falta información de autoría, dejar el archivo con filas marcadas "pendiente del usuario" (el usuario las completa). Probar el fallback con `hero-2/3` y categorías ausentes.
- [x] T055 [US1] Actualizar los e2e existentes que dependían de textos de cabecera/Inicio/Catálogo (`apps/web/e2e/auth.spec.ts`, `compra-multivendedor.spec.ts`, `mercado.spec.ts`, `pedido-tres-toques.spec.ts`, `producto-con-imagen.spec.ts`, `pedidos-helpers.ts`, `helpers.ts`) a roles accesibles o `data-testid`; no cambiar lo que verifican.
- [x] T056 [P] [US1] e2e `apps/web/e2e/rediseno-inicio-catalogo.spec.ts`: cabecera única y fija (`position: sticky`), hamburguesa en 360 px, redirección `/tiendas`→`/catalogo` y `/buscar?q=`→`/catalogo?q=`, buscador del hero → `/catalogo?q=tomate`, orden y categoría reflejados en la URL y tras recargar, "N productos" = total de la API, "Cargar más" sin repetidos, búsqueda sin tildes, "Agregar" → stepper, "Agotado" deshabilitado, carrusel por teclado y sin autoplay con `prefers-reduced-motion`.
- [x] T057 [P] [US1] Sin desbordes: comprobación a 360, 412 y 768 px con Playwright (`document.documentElement.scrollWidth <= innerWidth`) en `/` y `/catalogo` dentro del spec T056.
- [x] T058 [US1] e2e del criterio SC-001 (`rediseno-inicio-catalogo.spec.ts`): contar clics desde `/` hasta tener un producto en el carrito (< 3) como invitado.

### Punto de control de la Fase 3

- [x] T059 Lint, typecheck, unitarias, integración API y e2e (`pnpm test:web:e2e`) en verde; revisar a mano `/` y `/catalogo` en 360 y 1280 px. Commit `feat(011): cabecera única, inicio con hero y catálogo`. **Detenerse y esperar la revisión del usuario.**

---

## Fase 4: Historia 2 — Carrito y entrega (P2) — plan «Fase C» (1/3)

**Meta**: ver envío y total antes de pagar y pagar exactamente ese total.

**Prueba independiente**: con 2 puestos, el resumen muestra subtotal + S/ 5.00 = total y ese total es el del pedido creado (e2e T067).

- [x] T060 [US2] `lib/pedidos/api.ts`: `cotizar(items)` contra `POST /orders/cotizar` y hook `lib/carrito/use-cotizacion.ts` (debounce, cancelación de respuestas viejas, estado `calculando|ok|error`, bloquea "Continuar" mientras calcula, mensaje claro ante `PRODUCTO_NO_DISPONIBLE`/`STOCK_INSUFICIENTE`; el precio y el stock reales siguen mandando al crear el pedido).
- [x] T061 [P] [US2] `components/carrito/{ruta-navegacion,indicador-pasos,tarjeta-puesto,linea-item,resumen-sticky}.tsx`: "Catálogo › Mi carrito", pasos 1 Carrito · 2 Entrega · 3 Pago, tarjeta por puesto (icono, `nombrePuesto` + código sin duplicarlo, "n productos"), ítem con imagen, nombre, precio unitario, `QuantityStepper`, quitar (icono con `aria-label`) y subtotal del puesto; resumen sticky (productos, puestos, subtotal, envío, total, "Continuar", "Seguir comprando") con `data-testid="resumen-total"`.
- [x] T062 [US2] Reescribir `apps/web/src/app/(cliente)/carrito/page.tsx` en dos columnas (una en móvil con el resumen al final y barra de total fija), "Vaciar carrito" con `ModalConfirmar`, estado vacío con enlace al catálogo, esqueletos y error; **eliminar textos técnicos** ("El precio final lo calcula el servidor", "Si el pago en línea está habilitado…") y reescribirlos para el usuario.
- [x] T063 [US2] Paso Entrega (misma ruta o `?paso=entrega`): dirección y referencia (validación 5–200 como hoy), teléfono si existe, resumen y botón "Pagar con Mercado Pago · S/ X" con el X de la cotización; conservar la `Idempotency-Key`, el comportamiento de `components/pagos/boton-pagar.tsx` y la lógica de `pedido-respuesta-lenta`/`pedido-tres-toques` sin cambios.
- [x] T064 [P] [US2] Retirar/adaptar `components/pedidos/linea-carrito.tsx` y `resumen-pedido.tsx` si quedan sin uso, sin dejar código muerto ni importaciones rotas.
- [x] T065 [US2] Actualizar los e2e de compra (`compra-multivendedor.spec.ts`, `pedido-tres-toques.spec.ts`, `pedido-respuesta-lenta.spec.ts`, `pago-mercadopago.spec.ts`) a los nuevos selectores; deben pasar sin cambiar lo que verifican.
- [x] T066 [P] [US2] e2e `apps/web/e2e/rediseno-carrito.spec.ts`: tarjetas por puesto sin "(VERDURAS01)" duplicado, envío y total visibles **antes** de continuar, cambiar cantidad actualiza la cotización, vaciar con confirmación, carrito vacío con enlace, ausencia de los textos técnicos, botón de pago con el mismo monto.
- [x] T067 [US2] e2e SC-002 en el mismo archivo: el monto del resumen == `totalCents` del pedido creado (`GET /me/orders/:id`) y == monto de la preferencia enviada a MP simulado.

### Punto de control

- [x] T068 Lint, typecheck, unitarias, integración y e2e (incluido `pnpm test:web:e2e:pagos`) en verde. Commit `feat(011): carrito en dos columnas con cotización y paso de entrega`. **Detenerse y esperar revisión** (toca el camino de pagos: revisión explícita, aunque no cambia su lógica).

---

## Fase 5: Historia 3 — Ticket y detalle del pedido (P2) — plan «Fase C» (2/3)

**Meta**: confirmación visual del pago con código y PIN, y progreso por puesto.

**Prueba independiente**: pagar con MP simulado y ver el ticket con `AYM-XXXXXX` y el PIN (oculto/mostrable) en < 1 min (e2e T074).

- [x] T069 [US3] `lib/pedidos/api.ts` y `lib/pagos/use-auto-verificar-pago.ts`: tipos con `code`, `times`, `sandbox`; conservar el polling existente tal cual. `app/(cliente)/pedidos/[orderId]/resultado-pago/page.tsx`: estados "Confirmando tu pago…", aprobado (Ticket), rechazado (mensaje + "Reintentar pago") y pendiente (mensaje + volver más tarde); regreso sin id → redirigir a `/pedidos`.
- [x] T070 [US3] `components/pedidos/ticket-pedido.tsx` sobre `ui/ticket.tsx`: "Pedido AYM-XXXXXX" en monoespaciada grande (`data-testid="ticket-codigo"`), badge "Pago aprobado", fecha (`formatearFecha`), entregar en, envío, total; PIN grande siempre visible (`data-testid="ticket-pin"`) con el texto "Dale este PIN al repartidor" (antes iba oculto tras "Mostrar PIN": corregido en fix/011-pin-entrega); badge "Modo de prueba · sin dinero real" cuando `sandbox`. El PIN solo se pide/renderiza para el cliente dueño.
- [x] T071 [P] [US3] `components/pedidos/progreso-puesto.tsx`: por subpedido `Stepper` Pagado → Preparando → Listo → Recogido → Entregado con la hora de cada paso (`orders.paid_at` y `times`), ítems, subtotal y `EstadoBadge`; subpedido cancelado/rechazado con su estado propio; "Cancelar este puesto" como botón secundario de peligro pequeño con `ModalConfirmar`, visible **solo** cuando la regla actual lo permite (misma condición que `components/pedidos/acciones-subpedido.tsx` hoy; no cambiar la regla).
- [x] T072 [US3] Reescribir `app/(cliente)/pedidos/[orderId]/page.tsx` en dos columnas (Ticket a la izquierda, "Lo que prepara cada puesto" a la derecha; una columna en móvil) con botones "Ver mis pedidos", "Seguir comprando" y "Guardar ticket" (`window.print()`; `@media print` de T036 deja solo `[data-ticket]`); pedido ajeno/inexistente sigue mostrando el 404 de hoy (RB-01).
- [x] T073 [P] [US3] Ajustar `e2e/pago-mercadopago.spec.ts` y `e2e/entrega-repartidor.spec.ts` a los selectores nuevos sin cambiar su verificación (el repartidor sigue sin ver el PIN).
- [x] T074 [US3] e2e `apps/web/e2e/rediseno-cliente.spec.ts` (**el flujo completo pedido por la spec**): inicio → categoría → catálogo ordenado → agregar → carrito (resumen con envío) → entrega → MP simulado (`playwright.pagos.config.ts`) → resultado muestra ticket con código `AYM-` y PIN de 4 dígitos en < 60 s → Mis pedidos muestra el código con **una sola** etiqueta (`etiqueta-estado` con count 1 por fila). Incluye `"Mostrar/Ocultar PIN"`, badge de modo de prueba y que "Cancelar este puesto" no aparece donde la regla no lo permite.
- [x] T075 [P] [US3] Prueba de impresión: `page.emulateMedia({ media: 'print' })` y comprobar que solo el ticket es visible.

### Punto de control

- [x] T076 Lint, typecheck, unitarias, integración y e2e en verde. Commit `feat(011): ticket de confirmación y progreso por puesto`. **Detenerse y esperar revisión.**

---

## Fase 6: Historia 4 — Mis pedidos (P2) — plan «Fase C» (3/3)

**Meta**: lista compacta con una sola etiqueta y pago pendiente accionable.

**Prueba independiente**: un pedido pagado aparece en "En curso" con código y exactamente una etiqueta; uno sin pagar muestra cuenta regresiva y "Pagar" en la misma fila.

- [x] T077 [P] [US4] `components/pedidos/fila-pedido.tsx` (código monoespaciado, fecha, n.º de puestos, **un** `EstadoBadge`, total, flecha; si `PENDIENTE_PAGO`: `components/pagos/contador-expiracion.tsx` + botón "Pagar" con `boton-pagar.tsx` en la misma fila; `data-testid="fila-pedido"`) y `lista-pedidos.tsx` con secciones "En curso" (no terminales según `estadoVisible().terminal`) y "Anteriores".
- [x] T078 [US4] Reescribir `app/(cliente)/pedidos/page.tsx` con esqueletos, estado vacío con enlace al catálogo, error con reintento y carga progresiva (cursor existente); quitar las tarjetas grandes y las dos etiquetas simultáneas.
- [x] T079 [P] [US4] e2e `apps/web/e2e/rediseno-mis-pedidos.spec.ts`: secciones, una etiqueta por fila (pagado, sin pagar, vencido, reembolsado, entregado), contador y "Pagar" en la fila, vacío con enlace, y que el código coincide con el del detalle.

### Punto de control

- [x] T080 Lint, typecheck, unitarias, integración y e2e en verde. Commit `feat(011): mis pedidos con una sola etiqueta`. **Detenerse y esperar revisión.**

---

## Fase 7: Historia 5 — Vendedor, repartidor y admin (P3) + B7 — plan «Fase D»

**Meta**: mismo sistema visual en los demás roles sin cambiar sus flujos; documentar B7.

**Prueba independiente**: el vendedor cambia el nombre comercial y el cliente lo ve; el admin busca `AYM-…` y lo encuentra; el repartidor opera con botones grandes a 360 px.

- [x] T081 [US5] Layouts `app/(comerciante)/layout.tsx`, `app/(repartidor)/layout.tsx`, `app/(admin)/layout.tsx`, `app/(cuenta)/layout.tsx`: usar la cabecera global, tokens y `Card`/`Button`/`EstadoBadge`; tablas con encabezados, estados vacíos y esqueletos; sin cambiar rutas ni flujos.
- [x] T082 [P] [US5] Comerciante: `app/(comerciante)/mi-puesto/**` — en el formulario de tienda rotular el campo "Nombre comercial del puesto" (misma validación 2–60 y misma ruta `PUT /me/stalls/:id/store`), listas de pedidos con `EstadoBadge` y `Stepper` donde corresponda, `nombrePuesto` en los títulos.
- [x] T083 [P] [US5] Repartidor mobile-first: `app/(repartidor)/entregas/**` y `components/entregas/tarjeta-entrega.tsx` con botones grandes (≥ 48 px de alto, ancho completo en 360 px), etiqueta única; verificar que tomar/recoger/entregar con PIN no cambian y que el PIN sigue sin mostrarse.
- [x] T084 [P] [US5] Admin: `app/(admin)/admin/categorias/page.tsx` (editar imagen y orden con vista previa y fallback; usa `PATCH /categories/:id`), `app/(admin)/admin/pedidos/page.tsx` (búsqueda por código con `GET /orders?code=`, columna código, `EstadoBadge`), y estilos del resto (`puestos`, `usuarios`, `sectores`, `reembolsos`, `resumen`, dashboard de la spec 010) sin cambiar su comportamiento.
- [x] T085 [US5] _(OMITIDA por decisión del usuario del 2026-12-06: B7 es un paso manual en el panel de Mercado Pago; no se toca `mercadopago-pasarela.ts`)_ B7 (código, sin tocar la lógica de pagos): en `apps/api/src/modules/payments/infrastructure/mercadopago-pasarela.ts` comprobar que las tres `back_urls` apuntan a `${APP_WEB_URL}/pedidos/{orderId}/resultado-pago` (con `?estado=` o equivalente) y que `auto_return` solo se envía con URL https; añadir `statement_descriptor` y títulos legibles de los ítems **solo si no existen**; ampliar `mercadopago-pasarela.spec.ts` con esas comprobaciones sin debilitar las actuales.
- [x] T086 [US5] B7 (documentación manual): confirmar que `quickstart.md` §7 describe el paso manual del panel de Mercado Pago (nombre de la tienda en "te llevaremos a …", `APP_WEB_URL` en Render) y enlazarlo desde `docs/despliegue-pagos-008.md`.
- [x] T087 [P] [US5] e2e `apps/web/e2e/rediseno-roles.spec.ts`: comerciante renombra su puesto → el cliente lo ve en catálogo y carrito (y "Puesto <código>" si coincide con el código); admin edita orden/imagen de una categoría → el catálogo lo refleja; admin busca por código; repartidor a 360 px con botones ≥ 48 px; misma etiqueta de estado en los 4 roles para un mismo pedido.
- [x] T088 [P] [US5] Prueba de permisos nueva en `apps/api/test/pedidos-codigo.e2e-spec.ts` o `catalog-categorias-v2.e2e-spec.ts`: renombrar la tienda de un puesto ajeno → 404 idéntico al inexistente (RB-01) y categorías solo ADMIN (ya cubierto en T033: no duplicar, solo confirmar).

### Punto de control

- [x] T089 Lint, typecheck, unitarias, integración y e2e en verde (incluido `test:web:e2e:pagos`). Commit `feat(011): vendedor, repartidor y admin con el nuevo sistema visual; B7`. **Detenerse y esperar revisión.**

---

## Fase 8: Cierre y pulido — plan «Fase E»

- [x] T090 [P] Accesibilidad: recorrido con teclado de cabecera, drawer, menú de cuenta, carrusel, modal y stepper; `axe` (o `@axe-core/playwright` solo si ya está en el repo; si no, revisión manual y lista en `docs/evidencias/011.md`); contraste AA con un script que lea los tokens de `globals.css` (aviso `#B45309` sobre `#FEF3C7`, texto-sec, primario sobre blanco); `alt`/`aria-label` en todos los iconos e imágenes.
- [x] T091 [P] Rendimiento: `pnpm build` + `pnpm --filter web start`; Lighthouse móvil (3 corridas, mediana) en `/` y `/catalogo`: rendimiento ≥ 85 y accesibilidad ≥ 95; si no se llega, ajustar `sizes`, `priority`, carga diferida y JS de cliente; guardar los informes en `docs/evidencias/011/lighthouse/`.
- [x] T092 Capturas en 360, 768 y 1280 px de inicio, catálogo, carrito, ticket y mis pedidos en `docs/evidencias/011/` (ajustar `apps/web/playwright.capturas.config.ts` y el spec de capturas `apps/web/e2e`/`capturas/`), con datos del seed (`pnpm dev:seed-orders --volumen` para el catálogo).
- [x] T093 [P] Pruebas de carga: ejecutar `pnpm load:env:up` + `load:smoke` y `load:catalogo` para confirmar que el catálogo con `orden`/`total` no degrada el p95 (comparar con la línea base de `docs/evidencias/carga`); registrar el resultado.
- [x] T094 Redactar `docs/evidencias/011.md` (qué se hizo, decisiones, conteos de pruebas antes/después, Lighthouse, capturas, desviaciones de la spec) y actualizar `docs/00-ficha-maestra/` / `CLAUDE.md` (carpeta `components/ui`, `estadoVisible`, `nombrePuesto`, comando de captura, 71 acciones de auditoría) donde corresponda.
- [x] T095 Ejecutar la validación completa de `quickstart.md` (secciones 2–5) a mano o con los e2e y marcar lo verificado; confirmar los criterios SC-001…SC-008 de la spec uno por uno en `docs/evidencias/011.md`.
- [x] T096 `/speckit-converge`: comparar código contra spec/plan/tareas y añadir a este archivo lo que falte; corregir primero la spec si el código difiere (regla de CLAUDE.md).
- [x] T097 Verificación final: `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm test`, `pnpm --filter api test:e2e`, `pnpm test:web:e2e`, `pnpm test:web:e2e:pagos`; CI en verde. Commit `feat(011): cierre, evidencias y rendimiento`; abrir el PR (el usuario decide la fusión).

---

## Dependencias y orden de ejecución

- **Fase 1** → **Fase 2** (bloquea todo) → **Fases 3–7** → **Fase 8**.
- Dentro de la Fase 2: T005–T013 (migración) → T014–T018 (compartido; T014–T017 en paralelo) → T019–T029 (API; T019/T020/T021/T025/T026 pueden ir en paralelo salvo que compartan archivo de controlador) → T030–T035 (pruebas) ; T036–T043 (web) solo dependen de T016–T018 y pueden avanzar en paralelo con la API.
- **US1 (Fase 3)** depende de la Fase 2 completa. **US2 (Fase 4)** depende de T025 y de US1 (cabecera/contador). **US3 (Fase 5)** depende de US2 (flujo de pago) y de T026. **US4 (Fase 6)** depende de T016/T040 y puede hacerse en paralelo con US3 si hay dos personas, pero la regla de CLAUDE.md pide detenerse tras cada fase. **US5 (Fase 7)** depende de las Fases 2–3 (cabecera) y de T020/T019.
- Las fases se entregan en orden A→E; cada punto de control exige verde y revisión del usuario antes de seguir.

## Oportunidades de paralelismo

- Fase 2: T014, T015, T016, T017 (archivos distintos de `packages/shared` y `domain/`); T030–T034 (archivos de prueba distintos); T038–T041 (componentes UI independientes).
- Fase 3: T049, T050, T052, T054, T056, T057.
- Fase 7: T082, T083, T084 (roles distintos), T087, T088.
- Fase 8: T090, T091, T093.

## Estrategia de implementación

- **MVP**: Fases 1–3 (backend base + cabecera, Inicio y Catálogo): ya mejora lo más visible y se puede publicar como PR parcial.
- **Entrega incremental**: Fase 4–6 completan el flujo del cliente (carrito → ticket → mis pedidos); Fase 7 unifica los otros roles y cierra B7; Fase 8 demuestra los criterios medibles.
- **Reglas innegociables**: no tocar reglas de pedidos, pagos ni reparto; cualquier cambio en autenticación, permisos, inventario, pagos o máquinas de estado se revisa explícitamente con el usuario (T044, T068, T089 son puntos de revisión obligatoria); si aparece algo no previsto, detenerse y proponer el cambio en spec/plan.
