# Implementation Plan: Marketplace público, carrito multivendedor y pedidos

**Branch**: `005-marketplace-pedidos` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md) | **Estado**: Aprobada (2026-11-15)

**Input**: Feature specification from `specs/005-marketplace-pedidos/spec.md`

## Summary

Un visitante recorre tiendas y productos sin iniciar sesión (listados, búsqueda sin tildes, detalle). Un cliente
arma un carrito multivendedor en su dispositivo y, con sesión de CLIENTE, lo confirma: el servidor recalcula los
precios, descuenta el stock de **todos** los ítems en una sola operación indivisible y crea un pedido con un
subpedido por puesto. Cada comerciante gestiona los subpedidos de su puesto; el cliente sigue y cancela los suyos; el
admin los lista en solo lectura. Cancelar o rechazar devuelve el stock. Todo queda auditado.

Enfoque técnico ([research.md](research.md)):

- **Módulos nuevos `orders` e `inventory`** (ambos previstos en la constitución). `catalog` y `market` ganan solo
  lectura pública (R1).
- **Dos funciones SQL como frontera atómica:** `crear_pedido(p_cliente_id, p_idempotency_key, p_items, p_ctx)` y
  `cambiar_estado_subpedido(...)`, `SECURITY DEFINER`, con `EXECUTE` solo para el propietario y `service_role`. Se
  llaman por la conexión de servidor de la API, no por PostgREST (R2).
- **RB-03:** `SELECT … FROM products WHERE id = ANY(:ids) ORDER BY id FOR UPDATE`, validación completa antes de
  escribir, `UPDATE … WHERE stock >= :n` con 1 fila exigida y `CHECK stock >= 0` como tercera barrera; cualquier fallo
  hace `RAISE` y PostgreSQL revierte todo (R3).
- **Estados:** máquina del subpedido validada en el dominio **y** en la función SQL, comparadas por una prueba
  exhaustiva; la devolución de stock va en la misma transacción que el cambio de estado (R4, R15).
- **Idempotencia:** `Idempotency-Key` + `UNIQUE (customer_id, idempotency_key)` + `pg_advisory_xact_lock`; repetición →
  200 con el pedido existente (R5).
- **Marketplace sin cruzar módulos:** vista `v_puestos_publicos` publicada por `market`; búsqueda con `unaccent` +
  `pg_trgm` (plan B sin extensiones); paginación por cursor; caché HTTP de 60 s solo en listados (R8, R9, R10).
- **Carrito solo en el cliente** (`localStorage`, esquema versionado, precios de referencia refrescados con
  `GET /marketplace/products/lookup`) (R14).
- **Migración única aditiva** con verificación temprana contra Supabase real dentro de una transacción con `ROLLBACK`
  (R15, R16).

## Technical Context

**Language/Version**: TypeScript 6 estricto sobre Node.js 24; ESM. SQL de PostgreSQL 17 (plpgsql).

**Primary Dependencies**: ninguna nueva en la API ni en la web.

- **API:** NestJS 12, Drizzle ORM + postgres.js, zod 4, `@nestjs/swagger` (como la 003).
- **Web:** Next.js 16, React 19, Tailwind 4; `localStorage` y `crypto.randomUUID()` del navegador.
- **Base de datos:** extensiones `unaccent` y `pg_trgm` (de Supabase y de la imagen `postgres:17-alpine`).
- **Compartido:** `@mercado/shared` (enums de estados, esquemas de cantidad y de pedido, DTO de marketplace y
  pedidos, 8 acciones de auditoría, código `STOCK_INSUFICIENTE`).

**Storage**: PostgreSQL 17 (Supabase): 4 tablas nuevas (`orders`, `sub_orders`, `order_items`, `stock_movements`),
1 columna generada (`products.search_name`), 1 vista, 5 funciones, ampliación del `CHECK` de `audit_log` a 48
acciones ([data-model.md](data-model.md)). Redis no interviene (principio V).

**Testing**:

- **Vitest** unitarias: dominio de `orders` (transiciones, estado derivado, subtotal y redondeo) y de `inventory`;
  esquemas compartidos (cantidades por modo, ignorar precios); cursor de paginación; normalización de búsqueda;
  pruebas de arquitectura de `orders`, `inventory` y de los casos públicos de `catalog` y `market`.
- **Vitest + Supertest** con PostgreSQL y Redis reales en Docker (sin dobles de BD): funciones SQL, endpoints,
  aislamiento RB-01 (404 idéntico), permisos 401/403, idempotencia, recálculo de precio, auditoría escrita desde SQL
  validada con `validarDetalles`.
- **Concurrencia (RB-03) contra la BD real de pruebas:** 20 peticiones simultáneas sobre stock 5 (5 éxitos, 15
  `STOCK_INSUFICIENTE`, stock 0, Σ descuentos = 5), pedidos con los mismos productos en distinto orden (sin
  interbloqueo), cancelar y rechazar a la vez (una sola devolución), misma clave simultánea.
- **Verificación temprana contra Supabase real** (transacción con `ROLLBACK`, como T034a de la 003).
- **Playwright** (375 px): tienda → carrito con 2 puestos → pedido → el comerciante acepta → el cliente ve el estado.

**Target Platform**: API en Render, web en Vercel, base de datos en Supabase.

**Project Type**: aplicación web (monorepo pnpm: `apps/api`, `apps/web`, `packages/shared`).

**Performance Goals**: listados y búsquedas públicas en menos de 2 s con el catálogo de demostración (SC-007):
búsqueda con índice trigrama, imagen principal por unión lateral sin N+1, caché de 60 s. Crear un pedido de hasta 50
líneas en una sola llamada a la BD.

**Constraints**: sin estado en memoria; correcto sin Redis; el stock exacto nunca sale en endpoints públicos; ningún
precio del cliente se usa; imágenes servidas por la CDN de Storage; Render Free.

**Scale/Scope**: piloto con ~200 puestos y ~10 000 productos. 18 operaciones REST
([contracts/openapi.yaml](contracts/openapi.yaml)) y 9 pantallas nuevas (5 públicas o de cliente, 2 de comerciante o
admin, carrito y checkout).

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] **I. SDD:** spec en borrador a la espera de aprobación; rama `005-marketplace-pedidos`. Sin código antes de
      aprobar spec, plan y tareas. La spec se amplió con los supuestos que este plan descubrió (redondeo,
      disponibilidad, 404 de pedidos ajenos, producto inexistente en el checkout), antes de planificar el código.
- [x] **II. Monolito modular:** `orders` e `inventory` figuran en la constitución (sin enmienda). `domain/` sin NestJS,
      Drizzle, Redis ni Storage (prueba de imports). TypeScript de cada módulo sin tablas ajenas: `catalog` lee
      `market` solo por la vista `v_puestos_publicos`; `orders` obtiene los puestos del comerciante por
      `AccesoPuestos`. **Excepción acotada dentro de la BD:** las dos funciones SQL tocan `products`, `stalls`,
      `users` y `audit_log` (ver Complexity Tracking). Dependencias sin ciclos (`orders → market → auth`,
      `catalog → market` solo por la vista; `inventory` solo lee y no depende de otros módulos).
- [x] **III. Backend como única puerta:** el navegador solo llama a la API; el carrito local no es autoridad: el
      servidor valida cantidades, recalcula precios y decide el stock.
- [x] **IV. PostgreSQL fuente de verdad:** el descuento atómico condicional (`UPDATE … WHERE stock >= :n`) ocurre
      dentro de la transacción del pedido; 0 filas revierte; `CHECK stock >= 0`, `UNIQUE` de idempotencia y de un
      subpedido por puesto como red de seguridad; migración en `supabase/migrations` aplicada con Supabase CLI.
- [x] **V. Redis solo acelera:** no se usa. La caché de 60 s es HTTP; sin ella todo sigue correcto.
- [x] **VI. Backend sin estado:** ni sesiones ni carritos en memoria; cualquier instancia atiende; las funciones SQL
      serializan lo necesario (`FOR UPDATE`, bloqueo consultivo por transacción).
- [x] **VII. Contratos de API:** `/api/v1`, [contracts/openapi.yaml](contracts/openapi.yaml), esquemas zod
      compartidos, errores uniformes con **un código nuevo** (`STOCK_INSUFICIENTE`), `Idempotency-Key` obligatoria
      en `POST /orders`.
- [x] **VIII. Estados explícitos y auditados:** máquina del subpedido en `orders/domain` y en la función SQL, con
      prueba de equivalencia; toda transición y todo movimiento de stock audita (8 acciones nuevas, 48 en total).
- [x] **IX. Seguridad por defecto:** rol por `RolesGuard` (403) y límite de peticiones en públicos y en crear
      pedido. **Desviación:** la propiedad de un pedido o subpedido ajeno responde **404**, no 403 (decisión y desviación aprobadas por el usuario, 2026-11-15; el puesto ajeno sigue en 403; decisión del
      usuario, RB-01). Ver Complexity Tracking.
- [x] **X. Dependencias externas:** el marketplace y los pedidos no dependen de Storage para funcionar (sin imagen →
      marcador genérico); ningún servicio externo en el camino del pedido.
- [x] **XI. Pruebas:** unitarias con id de regla (`"RB-03 …"`), integración de endpoints críticos, 401/403/404 de
      permisos y aislamiento, concurrencia RB-03 contra BD real; Playwright para el camino crítico.
- [x] **XII. Móvil primero:** pantallas diseñadas a 375 px y comprobadas a 360 y 412 px.

### Complexity Tracking

| Desviación                                                                                                     | Por qué                                                                                                                 | Alternativa descartada                                                                                         |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Funciones SQL `crear_pedido` y `cambiar_estado_subpedido` leen/escriben tablas de otros módulos (principio II) | RB-03 exige todo-o-nada con bloqueo ordenado en una sola transacción; el límite entre módulos se mantiene en TypeScript | Orquestar desde TypeScript con `inventory` y `catalog`: más viajes, bloqueos largos, orden de bloqueo disperso |
| `catalog` lee la vista `v_puestos_publicos` publicada por `market`                                             | Visibilidad pública (puesto ACTIVO + comerciante ACTIVO) sin que `catalog` toque `stalls` ni `users`                    | `catalog` consulta `stalls`/`users`: rompe el principio II; módulo `marketplace`: exige enmienda               |
| 404 (no 403) para pedido o subpedido ajeno (principio IX)                                                      | Decisión del usuario (RB-01): no revelar si el id existe; ya es la práctica de la 003 con un producto de otro puesto    | 403 con auditoría `ACCESO_DENEGADO` (como puestos): distingue "ajeno" de "inexistente"                         |
| Código de error nuevo `STOCK_INSUFICIENTE`                                                                     | Lo pide la spec con su lista de productos; el cliente necesita distinguirlo de otras 409                                | Reutilizar `OPERACION_NO_PERMITIDA` con `regla`: obliga al front a leer `details` para el caso más común       |
| Dependencia de BD en `unaccent` y `pg_trgm`                                                                    | Búsqueda sin tildes con índice (decisión del usuario)                                                                   | Plan B documentado (`translate` + `btree`) si Supabase no las ofrece                                           |
| "RPC" por conexión directa y no por PostgREST                                                                  | La API ya usa postgres.js; la BD local no tiene PostgREST; `EXECUTE` queda cerrado a `anon`/`authenticated`             | `supabase-js .rpc()` con la service key: otro cliente, otra dependencia, otro camino                           |

## Project Structure

### Documentation (this feature)

```text
specs/005-marketplace-pedidos/
├── spec.md
├── plan.md              # este archivo
├── research.md          # fase 0
├── data-model.md        # fase 1
├── quickstart.md        # fase 1
├── contracts/openapi.yaml
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks (generado en la misma pasada)
```

### Source Code (repository root)

```text
packages/shared/src/
├── orders/{enums,schemas,schemas.spec,types}.ts    # EstadoSubpedido, EstadoPedido, cantidad por modo, CrearPedidoInput
├── marketplace/{schemas,types}.ts                  # filtros, cursor, DTO públicos
├── audit/acciones.ts                               # + 8 acciones (40 → 48)
└── errors.ts                                       # + STOCK_INSUFICIENTE (409)

apps/api/src/
├── modules/inventory/
│   ├── domain/            # movimiento.ts (tipos y motivos) (+ *.spec.ts)
│   ├── application/       # movimientos.service.ts (lectura), ports/
│   ├── infrastructure/    # schema.ts (stock_movements), drizzle-movimientos.repository.ts
│   └── inventory.module.ts
├── modules/orders/
│   ├── domain/            # transiciones.ts, estado-pedido.ts, subtotal.ts (+ *.spec.ts)
│   ├── application/       # ports/, crear-pedido, mis-pedidos, bandeja-comerciante, cambiar-estado, listar-admin
│   ├── infrastructure/    # schema.ts, drizzle-pedidos.repository.ts, errores-funciones.ts (SQL → ErrorDominio)
│   ├── presentation/      # orders.controller.ts, me-orders.controller.ts, me-sub-orders.controller.ts, dto.ts
│   └── orders.module.ts
├── modules/catalog/
│   ├── application/marketplace/   # casos de uso públicos de solo lectura
│   ├── infrastructure/drizzle-marketplace.repository.ts   # consulta v_puestos_publicos + products
│   └── presentation/marketplace.controller.ts             # productos, categorías, lookup
├── modules/market/
│   ├── application/marketplace/   # tiendas públicas
│   └── presentation/marketplace-stores.controller.ts      # /marketplace/stores[/id]
├── modules/audit/domain/detalles-por-accion.ts     # + detalles de las 8 acciones
├── common/http/cache-publica.ts                    # Cache-Control público de 60 s en listados
└── scripts/verificar-pedidos.ts                    # verificación temprana contra Supabase real (ROLLBACK)

apps/api/test/  pedidos-esquema, pedidos-crear, pedidos-estados, pedidos-idempotencia, pedidos-concurrencia,
                rb01-pedidos, marketplace-publico, marketplace-busqueda (*.e2e-spec.ts)
supabase/migrations/<timestamp>_marketplace_pedidos.sql

apps/web/src/
├── app/(publico)/                       # /, /tienda/[stallId], /buscar, /producto/[productId]
├── app/(cliente)/{carrito,pedidos,pedidos/[orderId]}/page.tsx
├── app/(comerciante)/mi-puesto/pedidos/page.tsx
├── app/(admin)/admin/pedidos/page.tsx
├── components/marketplace/              # TarjetaProducto, TarjetaTienda, Buscador, FiltroCategorias, Disponibilidad
├── components/pedidos/                  # LineaCarrito, ResumenPedido, InsigniaEstadoPedido, AccionesSubpedido
└── lib/{marketplace/api.ts,carrito/{almacen,use-carrito}.ts,pedidos/api.ts}

apps/web/e2e/  compra-multivendedor.spec.ts (375 px)
```

**Structure Decision**: monorepo existente; `orders` e `inventory` con la misma disposición que `market` y `catalog`.

## Notas

- **Next 16:** pendiente de lectura de `apps/web/AGENTS.md` y de la guía en `node_modules/next/dist/docs/` (T-web
  inicial); se mantiene el patrón de la 003 (`'use client'`, `<Suspense>` para `useParams`/`useSearchParams`, `<img>`
  con respaldo).
- **Revisión por bloques:** igual que en la 003, el agente se detiene al final de cada bloque (A, B, C) y espera la
  revisión del usuario; las fases dentro de un bloque son puntos de control, no paradas. Los bloques A y B tocan
  inventario, estados y permisos, por lo que su diff se revisa explícitamente (CLAUDE.md).
- **Ficha §7:** los estados de subpedido aquí definidos son los del recojo en el puesto; el flujo con reparto
  (`ESPERANDO_REPARTIDOR … EN_CAMINO`) llega con las specs 008 a 011 sin cambiarlos (research R7).

- **T057 (Next 16, Bloque C):** en pantallas cliente los parámetros de ruta se leen con `useParams()` y los de la
  URL con `useSearchParams()` dentro de `<Suspense>` (solo `/buscar`); `LayoutProps<'/'>` ya tipado. `/ingresar`
  no conservaba la ruta de regreso: `SoloVisitantes` lee ahora `?siguiente=` (solo rutas propias, `destinoSeguro`)
  y `api()` admite `cabeceras` propias (`Idempotency-Key`). `ApiError` conserva `details` (productos del 409).
  El grupo `(cliente)` no lleva layout común: el carrito es público (confirmar sin sesión lleva a ingresar) y solo
  `pedidos/` se protege (`RutaProtegida` CLIENTE).
