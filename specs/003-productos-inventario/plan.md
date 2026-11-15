# Implementation Plan: Productos, categorías, imágenes e inventario básico

**Branch**: `003-productos-inventario` | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md) | **Estado**: Borrador (pendiente de aprobación)

**Input**: Feature specification from `specs/003-productos-inventario/spec.md`

## Summary

El admin mantiene categorías globales. Cada comerciante crea y mantiene los productos de sus puestos
ACTIVOS (precio en céntimos, modo de venta por unidad o kilo, stock con ajuste auditado), sube hasta 3
imágenes por producto y una imagen de tienda con subida directa a Supabase Storage mediante URL firmada
emitida por la API. RB-01 en cada endpoint reutilizando `AccesoPuestos`.

Enfoque técnico ([research.md](research.md)):

- **Módulo nuevo `catalog`** (categorías, productos, imágenes de producto y stock del producto). El
  módulo `inventory` de la constitución se difiere a la spec 006, que decidirá si extrae el stock (R1).
- **RB-01 por composición:** `market` exporta `AccesoPuestos`; `catalog` lo llama al inicio de cada caso de
  uso y bloquea la fila del puesto (`FOR UPDATE`) en escrituras. Rutas anidadas
  `/me/stalls/{stallId}/products/…` (R2).
- **Imágenes sin estado en el servidor:** la ruta codifica puesto y producto/tienda
  (`puestos/{puestoId}/productos/{productoId}/{uuid}.ext`); la confirmación valida el prefijo exacto y la
  existencia del objeto. Sin tabla de subidas pendientes (R3).
- **Puerto de almacenamiento** `AlmacenImagenes` en `common/storage` (lo usan `catalog` y `market`), con
  adaptador Supabase y doble en memoria para pruebas y desarrollo local (R4).
- **Invariantes en PostgreSQL:** `CHECK` de precio, stock, estados y modo; índice único de nombre +
  presentación por puesto; `position 1..3` único por producto (máximo 3 imágenes) e índice único parcial de
  imagen principal (R5).
- **Stock:** ajuste con `SELECT … FOR UPDATE` del producto y auditoría anterior→nuevo (R6).
- **Migración aditiva** con tablas nuevas, ampliación del `CHECK` de auditoría (DROP + ADD con la lista
  completa de 40 acciones) y bucket/políticas de Storage protegidos para BD sin esquema `storage` (R7, R8).

## Technical Context

**Language/Version**: TypeScript 6 estricto sobre Node.js 24; ESM.

**Primary Dependencies**: las de la 002 más una nueva.

- **API:** NestJS 12, Drizzle ORM + postgres.js, zod 4, `@nestjs/swagger`; **nueva:** `@supabase/storage-js`
  (cliente oficial de Storage; ver Complexity Tracking).
- **Web:** Next.js 16, React 19, Tailwind 4; compresión con `canvas` del navegador (sin librería).
- **Compartido:** `@mercado/shared` (esquemas de categoría, producto, stock, imagen; enums; acciones de
  auditoría).

**Storage**: PostgreSQL 17 (Supabase): 3 tablas nuevas, ampliación del `CHECK` de `audit_log` y bucket
público `mercado-imagenes` en Supabase Storage ([data-model.md](data-model.md)). Redis no interviene.

**Testing**:

- **Vitest** unitarias: dominio de producto (precio, stock, modo de venta), reglas de ruta de imagen,
  política de imágenes (máximo 3, principal), `ErrorDominio`; pruebas de arquitectura de `catalog`.
- **Vitest + Supertest** con PostgreSQL y Redis reales en Docker y el doble de almacenamiento: RB-01 por
  endpoint (matriz), validaciones 400 antes de 403, ruta ajena rechazada, cuota de imágenes, stock concurrente.
- **Playwright** (375 px): solo el camino crítico (crear producto con imagen y verlo en su puesto); la
  subida a Storage se intercepta en el navegador (R4).

**Target Platform**: API en Render, web en Vercel, Storage en Supabase.

**Project Type**: aplicación web (monorepo pnpm: `apps/api`, `apps/web`, `packages/shared`).

**Performance Goals**: lista de 200 productos con miniaturas en menos de 3 s en celular (SC-007): una
consulta con la imagen principal por unión lateral, sin N+1; imágenes servidas por la CDN de Storage.

**Constraints**: sin estado en memoria; correcto sin Redis; imágenes ≤ 2 MB y ≤ 1280 px; Render Free.

**Scale/Scope**: piloto con ~200 puestos y decenas de productos por puesto. 16 operaciones REST
([contracts/openapi.yaml](contracts/openapi.yaml)) y 4 pantallas nuevas (3 de comerciante, 1 de admin) más el
control de imagen en la tienda existente.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] **I. SDD:** spec en borrador a la espera de aprobación; rama `003-productos-inventario`. Sin código
      antes de aprobar spec, plan y tareas.
- [x] **II. Monolito modular:** módulo `catalog` previsto en la constitución; `domain/` sin NestJS, Drizzle,
      Redis ni Storage (prueba de imports). `catalog` no toca tablas de `market`: usa `AccesoPuestos` y la
      FK a `stalls`. `market` tampoco toca tablas de `catalog`; ambos usan el puerto común de Storage.
      Dependencias sin ciclos (`catalog → market → auth`, `catalog → audit`). Ver Complexity Tracking.
- [x] **III. Backend como única puerta:** el navegador solo sube a una URL firmada de un solo objeto
      emitida por la API y nunca recibe credenciales privilegiadas; registra y borra solo vía API.
- [x] **IV. PostgreSQL fuente de verdad:** todo dato oficial en PostgreSQL; `CHECK`/`UNIQUE` como red de
      seguridad; migración en `supabase/migrations`. El stock está en PostgreSQL; el descuento atómico
      (RB-03) queda para la 006.
- [x] **V. Redis solo acelera:** no se usa.
- [x] **VI. Backend sin estado:** sin estado en memoria ni tabla de subidas; cualquier instancia atiende.
- [x] **VII. Contratos de API:** `/api/v1`, [contracts/openapi.yaml](contracts/openapi.yaml), esquemas zod
      compartidos, errores uniformes **sin códigos nuevos** (R9). Idempotencia: las altas se protegen con
      `UNIQUE` y la confirmación de imagen es idempotente por ruta única; no se exige `Idempotency-Key`.
- [x] **VIII. Estados explícitos y auditados:** estado de producto ACTIVO/INACTIVO en `catalog/domain`;
      toda operación crítica audita (FR-026) con 11 acciones nuevas.
- [x] **IX. Seguridad por defecto:** rol por `RolesGuard`; propiedad por `AccesoPuestos` (403 idéntico y
      auditado); bucket público solo de imágenes de catálogo (no son documentos sensibles); sin políticas de
      escritura para `anon`/`authenticated`; la clave de servicio solo vive en la API.
- [x] **X. Dependencias externas:** Storage tras el puerto `AlmacenImagenes`; si falla, el catálogo sin
      imágenes sigue funcionando y la subida responde 503 reintentable.
- [x] **XI. Pruebas:** unitarias, integración y matriz 403 con id `RB-01`; sin concurrencia RB-03/RB-04 (no
      toca reserva), pero sí ajustes de stock y confirmaciones simultáneas.
- [x] **XII. Móvil primero:** pantallas diseñadas a 375 px y comprobadas a 360 y 412 px.

### Complexity Tracking

| Desviación                                                                | Por qué                                                                                                                | Alternativa descartada                                                                     |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| El stock vive en `catalog` y no hay módulo `inventory`                    | El usuario fijó el stock en el producto; separar módulo sin tabla propia sería vacío (II exige no tocar tablas ajenas) | `inventory` con tabla `product_stock` 1:1: más tablas y uniones sin beneficio hasta la 006 |
| Dependencia nueva `@supabase/storage-js`                                  | Cliente oficial: firma de subida, `info` y borrado ya probados                                                         | `fetch` manual contra la API REST: más código propio y riesgo de forma errónea             |
| Puerto de Storage en `common/storage` compartido por `catalog` y `market` | La imagen de tienda pertenece a `market` y la de producto a `catalog`; duplicar el adaptador sería peor                | Módulo `media` nuevo: exige enmienda de la constitución (II)                               |

## Project Structure

### Documentation (this feature)

```text
specs/003-productos-inventario/
├── spec.md
├── plan.md              # este archivo
├── research.md          # fase 0
├── data-model.md        # fase 1
├── quickstart.md        # fase 1
├── contracts/openapi.yaml
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/
├── catalog/{enums,schemas,schemas.spec,types}.ts   # ModoVenta, EstadoProducto, producto, stock, imagen
├── audit/acciones.ts                               # + 11 acciones (R7)
└── (errors.ts sin cambios)

apps/api/src/
├── common/storage/                      # puerto AlmacenImagenes, reglas de ruta, doble en memoria
├── common/infrastructure/supabase-almacen.ts   # adaptador (o infrastructure de common)
├── modules/catalog/
│   ├── domain/            # producto.ts, imagenes.ts (cuota, principal), ruta-imagen.ts (+ *.spec.ts)
│   ├── application/       # ports/, categorias/, productos/, imagenes/, stock/ (casos de uso)
│   ├── infrastructure/    # schema.ts (Drizzle), drizzle-*.repository.ts
│   ├── presentation/      # categories.controller.ts, me-products.controller.ts, dto.ts
│   └── catalog.module.ts
├── modules/market/
│   ├── application/imagen-tienda/*.use-case.ts     # subir, confirmar, quitar imagen de tienda
│   └── presentation/me-stalls.controller.ts        # + 3 rutas de imagen de tienda
└── modules/audit/domain/detalles-por-accion.ts     # + detalles de las 11 acciones

apps/api/test/  catalog-*.e2e-spec.ts, rb01-productos.e2e-spec.ts, seed-catalogo.e2e-spec.ts
supabase/migrations/<timestamp>_productos_inventario.sql

apps/web/src/
├── app/(admin)/admin/categorias/page.tsx
├── app/(comerciante)/mi-puesto/[id]/productos/{page.tsx,nuevo/page.tsx,[productId]/page.tsx}
├── components/catalogo/   # ProductoForm, SelectorImagen, MiniaturaProducto, AjusteStock
└── lib/{catalogo/api.ts,imagenes/comprimir.ts}

apps/web/e2e/  producto-con-imagen.spec.ts (375 px)
```

**Structure Decision**: monorepo existente; módulo `catalog` nuevo con la misma disposición que `market`.

## Notas

- **Next 16 (T049, 2026-11-14):** `cacheComponents` está activo, así que todo hook que lee la URL
  (`useParams`, `useSearchParams`) va dentro de `<Suspense>`, como en las pantallas de la 002. Las pantallas
  nuevas son `'use client'` con ese patrón. Las imágenes vienen de Storage (otro origen): se usan con
  `<img>` y marcador de respaldo (`onError`), sin `next/image` (evita configurar `remotePatterns`). Sin otro
  cambio incompatible que afecte a estas pantallas.
- **Mensaje de `NOMBRE_EN_USO` (web):** sector, categoría y producto comparten el código; la web muestra el
  mensaje del servidor (que nombra cuál es) en lugar del texto fijo "sector".
