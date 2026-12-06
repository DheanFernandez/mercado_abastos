# Plan de implementación: Rediseño de la interfaz web y mejoras de apoyo

**Rama**: `011-rediseno-interfaz-web` | **Fecha**: 2026-12-04 | **Spec**: [spec.md](spec.md)

**Entrada**: especificación de `specs/011-rediseno-interfaz-web/spec.md` y decisiones técnicas del usuario (mensaje del plan).

## Resumen

Rediseño de la web (tokens, componentes base, cabecera única, Inicio, Catálogo, carrito, ticket, Mis pedidos y los otros
roles) con siete cambios pequeños de API que la interfaz necesita: código legible de pedido (B1), categorías con slug,
imagen y orden (B2), nombre del puesto y sector en las respuestas (B3, reutiliza `stores.name`), catálogo con orden y total (B4), cotización (B5), horas de
cada transición del subpedido (B6) y revisión del retorno de Mercado Pago (B7). Las reglas de negocio de pedidos, pagos
y reparto **no cambian**: las funciones SQL existentes solo ganan columnas auxiliares y un cálculo compartido.

Enfoque técnico: **una sola migración** (`supabase/migrations/<ts>_rediseno_interfaz.sql`: esquema por Drizzle + funciones
y backfill a mano, como la 008 y la 009), `packages/shared` como fuente de tipos/esquemas y de `estadoVisible`, y
componentes propios en `apps/web/src/components/ui` sin librerías nuevas.

## Contexto técnico

**Lenguaje/Versión**: TypeScript estricto, Node 24, pnpm 11.

**Dependencias principales**: NestJS 12 + Drizzle (api); Next.js 16.4 (App Router), React 19, Tailwind 4 (web); Zod en
`@mercado/shared`. **Sin dependencias nuevas**: los iconos son SVG en línea en un solo módulo (`components/ui/iconos.tsx`);
hoy no hay librería de iconos. Manrope sale de `next/font/google` (ya se usa Inter).

**Almacenamiento**: PostgreSQL (Supabase), extensiones `unaccent`/`pg_trgm` ya instaladas (spec 005) y función
`normalizar_busqueda`; Redis solo como caché de catálogo (`CatalogoCache`, clave = URL completa).

**Pruebas**: Vitest (shared y api unitarias), e2e de la API con Vitest + BD Docker (`pnpm --filter api test:e2e`),
Playwright (`apps/web/e2e`, `playwright.pagos.config.ts` con MP simulado), Lighthouse manual contra build de producción.

**Plataforma destino**: web móvil primero (360–412 px), Vercel + Render + Supabase + Upstash.

**Tipo de proyecto**: aplicación web (monorepo con `apps/web`, `apps/api`, `packages/shared`).

**Metas de rendimiento**: Lighthouse móvil en Inicio y Catálogo: rendimiento ≥ 85, accesibilidad ≥ 95; catálogo p95 sin
degradar respecto a hoy (la consulta nueva usa el índice existente de `search_name` y un `count` acotado).

**Restricciones**: no tocar reglas de pedidos/pagos/reparto; `domain/` sin NestJS/BD/Redis; módulos no tocan tablas ajenas
(única frontera: funciones SQL aprobadas); un recurso ajeno responde 404 idéntico (RB-01); PostgreSQL fuente de verdad.

**Escala/Alcance**: ~200 puestos, ~5 000 productos (SC-007 de la spec 003); ~12 pantallas rediseñadas; 1 migración;
1 endpoint nuevo (`POST /orders/cotizar`), 4 endpoints extendidos de forma retrocompatible.

## Verificación de la constitución

_Puerta: pasa antes de la investigación; se reevalúa tras el diseño._

- [x] I. SDD: spec 011 con rama `011-rediseno-interfaz-web`; la spec ya recoge la divergencia de numeración (010 estaba ocupada).
- [x] II. Monolito modular: B1/B5/B6 en `orders`, B2/B4 en `catalog`, B3 solo amplía lecturas (la tienda ya vive en `market`); sin accesos cruzados nuevos (ver Complejidad).
- [x] III. Backend como única puerta: la web solo consume la API; cotizar y reglas en el servidor.
- [x] IV. PostgreSQL fuente de verdad: código, tiempos y subtotales se calculan en SQL dentro de las funciones atómicas; cambios solo por `supabase/migrations`.
- [x] V. Redis solo acelera: la caché de catálogo se mantiene; clave con todos los parámetros; sin Redis el catálogo sigue correcto.
- [x] VI. Backend sin estado: sin cambios; el límite de uso de cotizar usa el mecanismo existente por usuario.
- [x] VII. Contratos: nuevo `contracts/openapi.yaml`, esquemas Zod en `packages/shared`, errores uniformes; `POST /orders/cotizar` es de solo lectura (no requiere `Idempotency-Key`).
- [x] VIII. Estados explícitos y auditados: **no se añaden estados ni transiciones**; solo se registran sus horas. Se amplía `audit_log_action_valida` de 70 a 71 acciones.
- [x] IX. Seguridad: el nombre del puesto lo sigue editando solo el vendedor dueño por la ruta existente (404 si ajeno), categorías solo ADMIN, cotizar solo CLIENTE con límite por usuario, el PIN sigue sin exponerse a otros roles.
- [x] X. Dependencias externas: B7 solo revisa la preferencia de Mercado Pago detrás del adaptador existente.
- [x] XI. Pruebas planificadas: unitarias (`estadoVisible`, generador de código, formato), integración (los 8 casos de la spec), permisos y concurrencia de código (ver Fase A), e2e web.
- [x] XII. Móvil primero: todas las pantallas desde 360 px; capturas en 360/768/1280.

**Reevaluación tras el diseño (Fase 1)**: sin cambios; ningún ítem pasa a ❌.

## Estructura del proyecto

### Documentación (esta funcionalidad)

```text
specs/011-rediseno-interfaz-web/
├── spec.md
├── plan.md              # este archivo
├── research.md          # decisiones y desviaciones respecto al mensaje del plan
├── data-model.md        # esquema, funciones SQL, auditoría, backfill
├── quickstart.md        # prueba manual de punta a punta
├── contracts/openapi.yaml
├── checklists/requirements.md
└── tasks.md             # lo genera /speckit-tasks
```

### Código fuente (ubicaciones reales)

```text
supabase/migrations/<ts>_rediseno_interfaz.sql      # Drizzle (columnas/índices) + SQL a mano (funciones, backfill, CHECK de auditoría)

packages/shared/src/
├── estado-visible/            # estadoVisible(pedido|subpedido) + estado-visible.spec.ts (todas las combinaciones)
├── formato/                   # formatearMoneda, formatearFecha es-PE (+ specs); apps/web/src/lib/formato.ts los reexporta
├── orders/                    # + codigo, cotización, tiempos en tipos y esquemas
├── marketplace/               # filtros: + orden, + categoria (slug); PaginaProductos {items,nextCursor,total}
└── catalog/                   # categoría con slug, imageUrl, order

apps/api/src/modules/
├── orders/
│   ├── domain/codigo-pedido.ts (+ spec)          # alfabeto Crockford sin ambiguos; generador puro (lo usan el seed y las pruebas)
│   ├── application/pedidos/cotizar.use-case.ts
│   ├── presentation/orders.controller.ts         # + POST /orders/cotizar, + filtro ?code en GET /orders
│   └── infrastructure/{schema.ts,drizzle-pedidos.repository.ts}
├── catalog/                                      # categorías (slug/imagen/orden) y listado paginado con total
└── market/                                       # sin cambios de esquema; la vista pública ya expone name y sector
apps/api/test/                                    # *.e2e-spec.ts nuevos (ver Fase A y E)

apps/web/src/
├── app/globals.css                               # tokens D1 (único archivo de tema)
├── app/layout.tsx                                # Manrope; cabecera y pie globales
├── app/(publico)/catalogo/page.tsx               # nueva; /buscar, /tienda y rutas antiguas redirigen
├── components/ui/                                # Button, EstadoBadge, Card, Stepper, EmptyState, Skeleton, PriceTag,
│                                                 #   QuantityStepper, ModalConfirmar, Ticket, iconos.tsx
├── components/layout/                            # CabeceraGlobal, MenuCuenta, DrawerMovil, PieDePagina
└── components/{inicio,catalogo,carrito,pedidos}/ # secciones de cada pantalla
apps/web/public/images/{hero,categorias}/         # hero-1..3.jpg, <slug>.jpg; créditos en docs/creditos-imagenes.md
apps/web/e2e/                                     # e2e actualizados (roles/data-testid) + nuevo rediseno-cliente.spec.ts
docs/evidencias/011/                              # capturas 360/768/1280 + Lighthouse
```

**Decisión de estructura**: se mantiene el layout actual del monorepo y de los módulos; los componentes base viven en
el `components/ui/` que ya existe (`ui.tsx` se divide en archivos y se reexporta para no romper importaciones). La ruta
pública de productos pasa de `/buscar` a `/catalogo`; `/tiendas` no existe hoy en el repo, pero se declara su redirección
(`next.config.ts`, `redirects`) junto con `/buscar → /catalogo` por compatibilidad con enlaces guardados.

## Seguimiento de complejidad

| Desvío                                                                                                                                     | Por qué es necesario                                                                                                                                                                                                      | Alternativa más simple descartada                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `crear_pedido` (función SQL de `orders`) lee `stalls`/`stores`/`categories` para copiar el sector (el nombre de la tienda ya se copia hoy) | Ya es la frontera atómica aprobada; el pedido guarda una **copia fija** (patrón de `stall_name`) para que el historial no cambie si el vendedor renombra                                                                  | Leer el puesto vivo al mostrar el pedido: rompería el historial y obligaría a `orders` a leer `market` |
| Una sola migración grande                                                                                                                  | Las funciones SQL (`crear_pedido`, `cambiar_estado_subpedido`, `recoger_subpedido`, `entregar_pedido`) se reemplazan completas y el CHECK de auditoría se redefine; separarlas dejaría estados intermedios inconsistentes | Una migración por backend B1…B6 (6 reemplazos de las mismas funciones)                                 |

## Fases de entrega

Cada fase termina con **lint, typecheck, unitarias, integración y e2e en verde y un commit** (`feat(011): …`), de modo que
se pueda abrir un PR parcial. Al terminar cada fase se detiene el trabajo y se revisa con el usuario (CLAUDE.md).

### Fase A — Backend B1–B6 + tokens y componentes base

1. Migración única (ver [data-model.md](data-model.md)): `orders.code`, `categories.slug/image_url/sort_order`,
   `sub_orders.{stall_sector_name, accepted_at, ready_at, picked_up_at, delivered_at}` (sin columnas nuevas en `stalls`);
   funciones `subtotal_linea`, `generar_codigo_pedido`, reemplazo de `crear_pedido`, `cambiar_estado_subpedido`,
   `recoger_subpedido`, `entregar_pedido`; CHECK de auditoría con **71** acciones.
2. `packages/shared`: tipos y esquemas; `estadoVisible` y formato con sus pruebas.
3. API: B1 (código en toda respuesta de pedido + `GET /orders?code=`), B2 (slug/imagen/orden, normalización, caché),
   B3 (`store` con `{stallId, code, name, sectorName}`; sin endpoint nuevo), B4 (orden, `categoria` por slug y `total`, con el cursor actual),
   B5 (`POST /orders/cotizar`), B6 (tiempos en el detalle).
4. Web: `globals.css` con tokens D1, Manrope, componentes de `components/ui/` con estados y accesibilidad.
5. Pruebas de la fase: las del apartado "Pruebas" más abajo para B1–B6 y `estadoVisible`.

### Fase B — P1: cabecera, Inicio y Catálogo

`CabeceraGlobal` (sticky, drawer móvil, menú de cuenta), `PieDePagina`, `/` con hero accesible, categorías y recién
llegados; `/catalogo` con URL sincronizada y "Cargar más"; redirecciones; imágenes y créditos. Se actualizan los e2e que
dependen de textos de la cabecera.

### Fase C — P2: carrito/entrega, ticket/detalle y Mis pedidos

`/carrito` en dos columnas con cotización, paso Entrega, pantalla de resultado con `Ticket` (impresión aislada), detalle
con stepper por puesto y cancelación en modal, `/pedidos` en curso/anteriores con `estadoVisible`.

### Fase D — P3: vendedor, repartidor, admin + B7

Tokens y componentes en los layouts de rol; el campo de nombre de la tienda de Mi puesto se rotula "Nombre comercial del puesto"; imagen/orden de categorías y
búsqueda por código en admin; repartidor con botones grandes. B7: revisión de `back_urls`/`auto_return` y del nombre de
la tienda en la preferencia (ver research D-09), sin tocar la lógica de pagos.

### Fase E — Cierre

e2e nuevo del flujo completo, Lighthouse móvil (Inicio, Catálogo), capturas 360/768/1280 en `docs/evidencias/011/`,
`docs/evidencias/011.md`, créditos de imágenes, actualización de `CLAUDE.md` y de la ficha si procede.

## Pruebas planificadas (resumen; el detalle va en tasks.md)

| Nivel           | Qué                                                                                                                                                                                                                                                                                                                                                                                                                                             | Dónde                                                   |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Unitarias       | `estadoVisible` (todas las combinaciones válidas + inválidas), generador/validador de código (formato, alfabeto sin 0/O/1/I/L), moneda y fecha es-PE                                                                                                                                                                                                                                                                                            | `packages/shared`, `apps/api/.../codigo-pedido.spec.ts` |
| Integración API | código único + backfill, concurrencia de creación con colisión forzada, catálogo (slug, tildes, 4 órdenes, total, cursor compuesto sin repetidos con precios iguales, cursor antiguo vigente, 400), cotizar = crear, cotizar sin reservar stock, nombre del puesto en respuestas (store.name, sector; sin cambios de permisos), categorías ordenadas + invalidación de caché + auditoría, tiempos por transición + backfill, CHECK de auditoría | `apps/api/test/*.e2e-spec.ts`                           |
| Contrato        | `rutas-declaradas` lee `contracts/openapi.yaml`                                                                                                                                                                                                                                                                                                                                                                                                 | existente                                               |
| e2e web         | Flujo nuevo (inicio → categoría → orden → agregar → carrito con envío → entrega → MP simulado → ticket con código y PIN → Mis pedidos con una etiqueta) y los existentes migrados a roles/`data-testid`                                                                                                                                                                                                                                         | `apps/web/e2e`                                          |
| No funcionales  | Lighthouse móvil, 360/768/1280 sin desborde, `prefers-reduced-motion`, teclado en el carrusel                                                                                                                                                                                                                                                                                                                                                   | manual + capturas                                       |

## Riesgos principales

1. **Reescribir funciones SQL críticas** (stock, estados): se copia cada cuerpo vigente (migraciones 008/009) y solo se
   añaden las líneas nuevas; las suites `pedidos-*`, `pagos-*` y `entrega-*` existentes deben seguir intactas.
2. **Cursor compuesto en `GET /marketplace/products`**: el orden por defecto sigue siendo `nombre` y el cursor antiguo sigue
   válido con él, así que web, asistente de IA, e2e y k6 no cambian; el riesgo es el desempate con precios o fechas iguales
   (prueba dedicada, research D-04).
3. **Imágenes**: las aporta el usuario en `apps/web/public/images/{hero,categorias}`; las que falten usan el reemplazo (color + icono).
4. **B7 manual**: el nombre de la tienda que muestra Mercado Pago se configura en su panel; queda en el quickstart (sección 7).
