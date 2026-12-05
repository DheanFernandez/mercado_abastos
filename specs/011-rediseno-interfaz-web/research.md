# Investigación (Fase 0): spec 011

Cada decisión indica **qué se hará**, **por qué** y **qué se descartó**. Las marcadas ⚠ se apartan de la letra del mensaje
del plan porque el repositorio ya tiene algo equivalente; se piden confirmación al revisar el plan.

## D-01 · Código de pedido dentro de `crear_pedido`

- **Decisión**: `orders.code text NOT NULL UNIQUE` con CHECK `^AYM-[2-9A-HJKMNP-TV-Z]{6}$`. Función SQL
  `generar_codigo_pedido()` que arma 6 caracteres del alfabeto Crockford **sin I, L, O, U** (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`
  menos 0 y 1 → `23456789ABCDEFGHJKMNPQRSTVWXYZ`, 30 símbolos). Se llama en el `INSERT INTO orders` de `crear_pedido` y, ante
  `unique_violation` sobre `orders_code_uidx`, reintenta hasta 5 veces con un subbloque `BEGIN … EXCEPTION`.
- **Por qué**: la generación ha de ser atómica con la creación y no depender de la API; con 30⁶ ≈ 7,3·10⁸ combinaciones la
  colisión es rarísima, pero el reintento la hace imposible de observar. Se excluye también la `U` por ser parte del
  alfabeto Crockford original solo como dígito de control (se evitan palabras malsonantes).
- **Backfill** (misma migración): `ALTER TABLE … ADD COLUMN code text`; bucle `UPDATE` por pedido con el mismo generador;
  luego `SET NOT NULL` y `UNIQUE`. Orden de los pedidos existentes: `created_at`.
- **Generador en TypeScript**: `domain/codigo-pedido.ts` replica alfabeto y formato solo para validar (pruebas, seed, búsqueda
  del admin normaliza `aym-ab12cd` → `AYM-AB12CD`). La **fuente** es SQL.
- **Descartado**: generarlo en la API (rompe la atomicidad y la idempotencia de `crear_pedido`); secuencia numérica (adivinable,
  y la spec pide formato aleatorio).

## D-02 · Categorías: slug, imagen y orden

- **Decisión**: `categories.slug text NOT NULL UNIQUE` (`^[a-z0-9]+(-[a-z0-9]+)*$`), `image_url text NULL` (ruta relativa
  `/images/categorias/<slug>.jpg` o URL https), `sort_order int NOT NULL DEFAULT 100`. El slug se deriva del nombre con
  `normalizar_busqueda` + guiones; solo cambia si el admin lo pide (no al renombrar, para no romper enlaces).
- **Normalización de nombres**: la migración pasa cada nombre a "Mayúscula inicial + resto minúscula" (`Verduras`) y, si dos
  categorías colapsan (índice único por `lower(name)` ya lo impide hoy), se conserva la de más productos. La API aplica la
  misma regla al crear/renombrar.
- **Semilla**: `image_url = '/images/categorias/' || slug || '.jpg'` para las categorías sembradas; en `public/images/categorias`
  ya hay `abarrotes`, `frutas`, `frutas-de-temporada`, `tuberculos`, `verduras` y `todas`. Una categoría sin archivo usa el
  reemplazo visual del front (FR-029).
- **Caché**: `CategoriesController` ya lleva `@InvalidaCatalogo()`, así que editar imagen/orden vacía `cat:*` sin código nuevo.
- **Orden del listado público**: `ORDER BY sort_order, name, id`.

## D-03 · Nombre comercial del puesto = `stores.name` (decisión del usuario, 2026-12-04)

- **Hallazgo**: `stores.name` ya existe (2–60 caracteres, NOT NULL), lo edita el comerciante (`PUT /me/stalls/:id/store`, acción
  de auditoría `TIENDA_EDITADA`) y `sub_orders.stall_name` ya guarda su copia fija al crear el pedido (viene de
  `v_puestos_publicos.name`).
- **Decisión**: **no** se crea `stalls.trade_name`, ni `PUT /me/stalls/{id}/trade-name`, ni la acción
  `PUESTO_NOMBRE_COMERCIAL_EDITADO`. Las respuestas de producto, carrito y pedido devuelven
  `store: { stallId, code, name, sectorName }` (nombre de la tienda junto al código y al sector del puesto). La única copia fija
  nueva en `sub_orders` es el sector (`stall_sector_name`).
- **Fallback en la UI**: si `name` está vacío o es igual al código (sin distinguir mayúsculas), se muestra "Puesto <código>"; así
  desaparece "Puesto VERDURAS01 (VERDURAS01)". La regla vive en un único helper de la web (`nombrePuesto(store)`).
- **Edición**: en Mi puesto, el campo existente "nombre de la tienda" pasa a rotularse "Nombre comercial del puesto" (misma
  validación 2–60 y mismos permisos: solo el comerciante dueño; ajeno → 404). Sin cambios de API.

## D-04 · Catálogo: orden y total, **conservando el cursor** (decisión del usuario, 2026-12-04)

- **Hallazgo**: `GET /marketplace/products` usa cursor opaco (`after`, `nextCursor`, `{n: search_name, i: id}`) y orden fijo por
  `search_name, id`; la búsqueda ya usa la columna generada `search_name = normalizar_busqueda(name)` con `pg_trgm`
  (aprobado: se reutiliza en lugar de `unaccent()` por fila).
- **Decisión (retrocompatible)**: no se migra a `page`. Se **añaden** parámetros opcionales y un campo a la respuesta:
  - `orden = recientes | precio_asc | precio_desc | nombre`. **Por defecto `nombre`** (el comportamiento actual), de modo que web,
    asistente de IA, e2e y k6 siguen igual sin tocarlos; la nueva pantalla de catálogo envía `orden=recientes` de forma explícita.
  - `categoria` (slug) **además de** `categoryId` (uuid, existente). Si llegan ambos y apuntan a categorías distintas → 400.
    Un slug inexistente devuelve lista vacía con `total: 0`.
  - **Cursor compuesto**: `{ o: orden, v: valor del orden, i: id }`; `v` es `search_name`, `price_cents` o `created_at` ISO según el
    orden. Todos los órdenes terminan en `id` (estable aunque haya precios o fechas iguales). El cursor antiguo `{n, i}` sigue
    siendo válido solo con `orden=nombre`. Un cursor de otro orden o manipulado → 400 `VALIDACION` (como hoy).
  - `limit`: se conserva el actual (`LIMITE_PAGINA_DEFECTO`/`LIMITE_PAGINA_MAXIMO`); se verificó: defecto 20 y máximo 50. Se conservan (no se cambian);
    la spec, el contrato y las pruebas usan 50.
  - Respuesta: `{ items, nextCursor, total }`. `total` es **nuevo y aditivo** (los clientes antiguos lo ignoran): cantidad de productos
    visibles que cumplen `categoria`/`categoryId` y `q` (no depende de `orden`, `after` ni `limit`).
- **Caché del total**: el `count(*)` se guarda en Redis con `CatalogoCache` bajo la clave `total:<puesto|*>:<categoriaId|*>:<q normalizado>`
  (los mismos parámetros que lo determinan), TTL 60 s (el actual), indexada en `cat:keys`, así que `@InvalidaCatalogo()` y las
  invalidaciones existentes la vacían. Sin Redis, se cuenta en PostgreSQL (más lento, igual de correcto). La respuesta completa
  sigue cacheada por `CachePublicaInterceptor` con la URL completa como clave; para evitar fragmentación por el orden de los
  parámetros se canonicaliza la URL (parámetros ordenados) antes de formar la clave.
- **Tienda**: `GET /marketplace/stores/:stallId/products` recibe `orden` y devuelve `total` por el mismo código (el filtro por puesto
  entra en la clave del total); sin otros cambios.
- **Validación**: Zod en `packages/shared`: `orden` desconocido, `categoria` con formato inválido o `limit` fuera de rango → 400.
- **Descartado**: paginar por `page`/`OFFSET` (rompería a los consumidores actuales, decisión del usuario).

## D-05 · Cotizar con la misma función de cálculo

- **Hallazgo**: el cálculo está **dentro** de `crear_pedido` (subtotal por línea `greatest(1, round(precio × cantidad))`, suma por
  puesto, envío fijo) y se mezcla con bloqueos y escritura.
- **Decisión**: extraer a SQL dos funciones puras: `subtotal_linea(precio int, cantidad numeric) → int` (IMMUTABLE) y
  `cotizar_pedido(p_items jsonb, p_envio_cents bigint) → jsonb` (STABLE, **sin `FOR UPDATE` ni escritura**) que valida con las
  mismas reglas de cantidad y disponibilidad y devuelve subtotales por puesto, envío y total. `crear_pedido` pasa a usar
  `subtotal_linea`, de modo que la fórmula vive en un único sitio. La API llama `cotizar_pedido` con `ENVIO_TARIFA_FIJA`
  (misma constante que usa hoy al crear con pago).
- **Prueba obligatoria**: `cotizar.total === pedido.total` para varias combinaciones (kilos fraccionarios, redondeo mínimo 1
  céntimo, varios puestos) y "cotizar no cambia el stock".
- **Errores**: los mismos de la creación (`VALIDACION`, `PRODUCTO_NO_DISPONIBLE`, `STOCK_INSUFICIENTE`), así el carrito muestra
  un solo manejo. Un stock insuficiente en la cotización es informativo (el stock real se reserva al crear).
- **Límite de uso**: guard por usuario ya existente en la API (el mismo de `POST /orders`), clave propia `cotizar`, 30/min.
- **Descartado**: duplicar la fórmula en TypeScript (riesgo de divergencia, exactamente lo que la spec quiere evitar).

## D-06 · Tiempos por transición del subpedido

- **Decisión**: columnas `accepted_at`, `ready_at`, `picked_up_at`, `delivered_at` (`timestamptz NULL`) en `sub_orders`.
  Se fijan con `now()` dentro de `cambiar_estado_subpedido` (ACEPTAR, MARCAR_LISTO; **si el subpedido pasa directo de
  PENDIENTE a LISTO, `accepted_at` queda NULL**), `recoger_subpedido` y `entregar_pedido` (todos los subpedidos que pasan a
  ENTREGADO). El "Pagado" del stepper usa `orders.paid_at` (ya existe).
- **Backfill**: a partir de `audit_log` (`SUBPEDIDO_ACEPTADO`, `SUBPEDIDO_LISTO`, `SUBPEDIDO_RECOGIDO`, `PEDIDO_ENTREGADO`,
  `SUBPEDIDO_ENTREGADO` de la 005) con `entity_id` del subpedido o del pedido, tomando el `MIN(occurred_at)`; lo que no se
  encuentre queda NULL y la UI muestra el paso sin hora.
- **Exposición**: el detalle del pedido (`GET /me/orders/:id`, también la vista del comerciante) devuelve
  `times: { acceptedAt, readyAt, pickedUpAt, deliveredAt }` por subpedido, sin cambiar las demás respuestas.

## D-07 · Auditoría ampliada

El CHECK `audit_log_action_valida` se redefine **con la lista completa** (las 70 actuales + 1): `CATEGORIA_EDITADA`
(imagen, orden o slug). La asignación de códigos al crear pedidos ya queda cubierta por `PEDIDO_CREADO`
(se añade `codigo` a sus `details`); el backfill de la migración no se audita (es mantenimiento, como las de las specs
anteriores). La prueba existente que cuenta las acciones se actualiza a 71.

## D-08 · `estadoVisible` y formatos en `packages/shared`

- **Decisión**: `estadoVisible({ estado, estadoPago, subpedidos? })` (con `subpedidos` calcula "En camino" para un pedido) vive en `packages/shared/src/estado-visible/` (puro,
  sin React) y devuelve `{ label, tone, terminal }` con `tone ∈ aviso | exito | peligro | neutro | info`. `apps/web/` solo lo
  traduce a clases. Así lo usan los cuatro roles y tiene Vitest sin montar `apps/web` (que hoy no tiene runner de
  pruebas unitarias). La matriz completa (estado derivado del pedido × `estado_pago`; subpedido × `estado_pago`) se escribe como
  tabla en `data-model.md` y el spec la recorre entera.
- Formato: `formatearMoneda(centimos)` → `S/ 9.50`; `formatearFecha(iso)` → `4 dic. 2026, 5:12 p. m.` con
  `Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima' })` y normalización de "a. m./p. m." (los espacios finos de ICU se
  sustituyen por espacio normal para que la salida sea idéntica entre Node y navegador).

## D-09 · B7: retorno de Mercado Pago

- **Hallazgo**: `mercadopago-pasarela.ts` ya envía `back_urls` y `auto_return: 'approved'` solo si la URL de éxito es
  `https` pública (localhost se rechaza). El "te llevaremos a ." vacío de MP indica que, en el momento de la prueba, el
  `back_urls.success` era vacío/no público o que la cuenta de la tienda no tiene nombre configurado.
- **Plan de revisión** (Fase D): (1) comprobar que las tres `back_urls` apuntan a
  `${APP_WEB_URL}/pedidos/{orderId}/resultado-pago` con `?estado=…`; (2) comprobar `APP_WEB_URL` en Render
  (`https://ayacuchomarket.com`); (3) enviar `statement_descriptor: 'AYACUCHOMARKET'` y `items[].title` legibles;
  (4) el nombre de la tienda que MP muestra en "te llevaremos a …" sale de la **configuración de la cuenta de la aplicación**
  (panel de Mercado Pago), no del código: el paso manual queda documentado en `quickstart.md` (sección 7), no en el código.
  Sin cambios en la lógica de pagos; solo parámetros de la preferencia y su prueba unitaria.

## D-10 · Frontend: tema, fuente, iconos, imágenes

### Tokens D1 (decisión del usuario, solo modo claro)

| Token            | Valor                    | Uso                                                         |
| ---------------- | ------------------------ | ----------------------------------------------------------- |
| navy             | #0F172A                  | texto principal, ticket, cabecera oscura si hace falta      |
| primario         | #0B6FC4                  | botones principales, enlaces, pestaña activa (texto)        |
| primario-hover   | #095A9F                  | hover/active de primario                                    |
| primario-claro   | #E7F2FC                  | fondo de pestaña activa, franja del catálogo, chips activos |
| fondo            | #FFFFFF                  | fondo de página                                             |
| superficie       | #F5F8FC                  | tarjetas secundarias, barra lateral, resumen                |
| borde            | #E3E8EF                  | bordes de tarjetas, inputs, separadores                     |
| texto-sec        | #5B6576                  | subtítulos, textos de ayuda                                 |
| exito            | #15803D sobre #DCFCE7    | Entregado, Pago aprobado                                    |
| aviso            | #B45309 sobre #FEF3C7    | Falta pagar, Pendiente                                      |
| peligro          | #B91C1C sobre #FEE2E2    | Cancelado, Rechazado, botón peligro                         |
| neutro           | #475569 sobre #F1F5F9    | Venció sin pagar, Reembolsado                               |
| contador-carrito | #DC2626 con texto blanco | badge del carrito                                           |

- **Radios**: 10 px (inputs, botones, badges grandes), 16 px (tarjetas), 24 px (hero, ticket), 9999 px (píldoras, badges).
- **Sombras**: sm = `0 1px 2px rgba(15,23,42,.06)`; md = `0 4px 16px rgba(15,23,42,.08)`; lg = `0 12px 32px rgba(15,23,42,.12)`.
- **Tipografía**: Manrope (next/font); títulos 700–800, texto 400–500; precios con `font-variant-numeric: tabular-nums`; código de pedido en monoespaciada del sistema.
- Todas las combinaciones texto/fondo deben cumplir contraste AA.

- **Tokens**: se reescribe el bloque `@theme` de `apps/web/src/app/globals.css` (único archivo de tema) con los valores D1,
  conservando los **nombres** de las variables actuales (`--color-primario`, `--color-borde`, …) para que las pantallas aún no
  migradas no se rompan, y añadiendo `--color-navy`, `--color-primario-claro`, `--color-aviso(-fondo)`, `--radius-{control,tarjeta,hero}`.
  El color `theme-color` del viewport pasa a navy `#0F172A`.
- **Fuente**: `Manrope` con `next/font/google` (pesos 400, 500, 700, 800), reemplaza a Inter en `layout.tsx`.
- **Iconos**: SVG en línea (24 px, `currentColor`, `aria-hidden` o `aria-label` según uso) en un único módulo; sin paquete.
- **Imágenes**: todo con `next/image`, `sizes` por breakpoint, `priority` solo en la primera del hero, `loading="lazy"` por
  defecto en el resto; un componente `ImagenConFallback` (color + icono) para categorías/productos/hero que no cargan.
  **Las imágenes las aporta el usuario** en `apps/web/public/images/{hero,categorias}` (no se descarga nada). Las que falten se
  sustituyen por el reemplazo visual (color + icono) sin romper la página; `docs/creditos-imagenes.md` se redacta con los datos
  de autoría que el usuario indique.
- **Carrusel**: componente propio (`role="region"` + `aria-roledescription="carrusel"`, botones anterior/siguiente/pausa,
  puntos como `tablist`), autoplay 6 s que se desactiva con `prefers-reduced-motion`, al enfocar o con el botón de pausa.
- **Rutas**: la ruta de Inicio sigue en `/`; el catálogo pasa a `/catalogo` (URL con `categoria`, `q`, `orden`; el cursor de "Cargar más" no va en la URL); `/buscar`
  y `/tiendas` redirigen. "Mis pedidos" sigue en `/pedidos` (no se renombra para no romper e2e ni enlaces de correos).
- **Impresión del ticket**: `@media print` oculta todo salvo `[data-ticket]` (clase de utilidad en `globals.css`) y `window.print()`.
- **Verificado en las guías de Next 16 (T001)**: `next/font/google` admite `weight` como arreglo (`['400','500','700','800']`) y
  `variable: '--font-manrope'`; `redirects()` en `next.config.ts` admite `source`/`destination`/`permanent`, y el archivo ya
  exporta una función `config(phase)`, por lo que se añade `async redirects()` en el objeto devuelto. Sin diferencias con lo planeado.
- **Selectores e2e**: los componentes nuevos exponen `data-testid` estables (`cabecera`, `nav-catalogo`, `carrito-contador`,
  `tarjeta-producto`, `ordenar-por`, `resumen-total`, `ticket-codigo`, `ticket-pin`, `fila-pedido`, `etiqueta-estado`) y roles ARIA.

## D-11 · Rendimiento y accesibilidad

- Inicio y Catálogo son páginas cliente hoy; se mueve a **componentes de servidor** lo que no necesita estado (hero estático,
  "¿Cómo funciona?", beneficios) y solo carrusel, buscador y listados quedan como cliente, para reducir JS.
- Lighthouse se mide contra `next build && next start` (no `dev`), perfil móvil, 3 corridas, mediana.
- Contraste: el aviso `#B45309` sobre `#FEF3C7` da 4,6:1 (AA); `texto-sec #5B6576` sobre blanco 5,9:1; se valida con script en la Fase E.

## D-12 · Datos de demostración

El seed (`pnpm dev:seed-orders --volumen`) se actualiza para asignar slugs/orden a categorías, nombres de tienda distintos del código a algunos puestos; no cambia reglas.
