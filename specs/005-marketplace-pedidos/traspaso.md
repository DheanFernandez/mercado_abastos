# Traspaso de las specs 005+006 (marketplace-pedidos)

Rama `005-marketplace-pedidos` (2026-11-15), creada desde `main`. Spec, plan y tareas aprobados por el usuario.
`tasks.md` marca **T001–T056 hechas** (Bloques A y B completos). Queda el Bloque C. Último commit del Bloque A:
`8a03619`. **El agente se detuvo en el checkpoint B a la espera de la revisión del usuario** (resultados en `docs/evidencias/005.md`, «Bloque B»).

## Estado

- **Bloque A (fases 1–4), hecho:** contratos compartidos, migración, funciones SQL, verificación en Supabase
  real, marketplace público y pedidos por API (camino principal) con auditoría.
- Pruebas (tras el Bloque B): 376 unitarias (api) + 54 de shared; **699 e2e** en 54 archivos, en verde. `lint`, `build`,
  `format:check` en verde; `pnpm --filter api db:generate` sin cambios pendientes.
- Commits: `6916426` (plan y tareas), `7dd7f03` (correcciones de `/speckit-analyze`), `8a03619` (Bloque A).
- `docs/evidencias/005.md` ya tiene T018 y los resultados del Bloque A; se completa en el cierre (T075).

## Producción: NO se ha tocado

- La migración `20261115215330_marketplace_pedidos.sql` **no está aplicada en Supabase**. Se aplica en T072
  (`supabase db push` contra el proyecto enlazado, el «db push --remote» del usuario), **antes del merge** y
  solo tras el dry-run (T071) y con la aprobación expresa del usuario en ese momento. Es aditiva: la API
  anterior sigue funcionando con ella.
- T018 se ejecutó contra Supabase real **con `ROLLBACK`**: no dejó nada. Re-ejecutable con
  `pnpm --filter api pedidos:verificar` (lee `SUPABASE_DB_URL` de `.env.supabase`, ignorado; nunca imprime
  valores). Tras el `db push` detecta la migración ya aplicada y verifica sin reaplicarla.
- El código desplegado en Render sigue siendo el de la 003. No hay variables nuevas obligatorias en Render;
  opcionales: `MARKETPLACE_RL_PUBLICO` (por defecto 120/60) y `ORDERS_RL_CREAR` (30/900).

## Decisiones aprobadas por el usuario

- **404 (no 403)** para pedido o subpedido ajeno, como desviación documentada del principio IX (igual que un
  producto de otro puesto en la 003). Un puesto ajeno sigue respondiendo 403.
- **`STOCK_INSUFICIENTE` (409)** es un código de error nuevo, registrado en `@mercado/shared`.
- **`db push`** se confirma en el dry-run de T072.
- «RPC» = llamada directa `SELECT crear_pedido(...)` por la conexión de servidor de la API, sin PostgREST; las
  funciones tienen `EXECUTE` cerrado a `PUBLIC`, `anon` y `authenticated`.
- Revisión por bloques (A, B, C), como en la 003.

## Decisiones de implementación (a revisar)

- **Búsqueda:** se queda `unaccent` + `pg_trgm` (disponibles en Supabase y en el Docker local, en el esquema
  `extensions`); **no** se aplica el plan B de columna normalizada con `translate`.
- **`stock_movements`:** el trigger de solo inserción bloquea `UPDATE` y `DELETE`, pero **no `TRUNCATE`**
  (las pruebas de otras specs vacían `products` y `users` con `CASCADE`).
- **Límite de peticiones al crear pedido (corregido en el Bloque B por decisión del usuario):** por usuario
  autenticado (`LimiteUsuarioGuard`, clave `userId`, `ORDERS_RL_CREAR` 30/900) y un tope alto por IP
  (`ORDERS_RL_CREAR_IP` 300/900). `LimiteIpGuard` también lee el límite declarado en la clase y `AuthModule`
  exporta `LIMITE_IP`.
- `crear_pedido` lleva un cuarto parámetro `p_ctx` (IP e id de petición) para la auditoría escrita desde SQL;
  `cambiar_estado_subpedido` lleva `p_pedido_id` opcional (cancelación del cliente por pedido + subpedido).
- La misma clave de idempotencia con otro contenido → 409 `OPERACION_NO_PERMITIDA`
  (`regla = CLAVE_IDEMPOTENCIA_REUTILIZADA`).
- Subtotal = max(1, redondeo a la mitad hacia arriba de precio × cantidad); máximo 100 por línea y 50 líneas.
- `catalog` lee la visibilidad pública solo por la vista `v_puestos_publicos` (SQL explícito); `OrdersModule`
  importa `AuthModule` y `MarketModule` (no `InventoryModule` ni `AuditModule`).
- La cancelación del cliente se audita como `PEDIDO_CANCELADO` (entidad `SUBPEDIDO`, con `pedidoCancelado`).
- **Pruebas previas ajustadas:** `catalog-esquema` (40 → 48 acciones y migración aditiva que aplica las
  posteriores a la 003) y `seed-admin` (las rutas públicas permitidas incluyen `GET /marketplace/…`).
- Los heredocs largos de Bash comen las barras invertidas y fallan con comillas: crear archivos con Write/Edit.

## Pendientes

- **Bloque B (T044–T056): hecho** (concurrencia 20/5: 5 éxitos, 15 `STOCK_INSUFICIENTE`, stock final 0; matriz T044: 60
  combinaciones, 0 divergencias; ver `docs/evidencias/005.md`). Diferidos anotados en `docs/pendientes-005.md`.
- **Bloque C (T057–T069, más T068a: e2e de SC-001, pedido en 3 toques):** pantallas móviles (leer antes `apps/web/AGENTS.md`), carrito en `localStorage`
  sobre la lógica pura de `@mercado/shared` (`carrito.ts`), e2e `compra-multivendedor` a 375 px.
- **Bloque C (T057–T068a): hecho** (11 pruebas de navegador a 375 px en verde, capturas en `docs/evidencias/005-capturas/`). Falta T069 (guía quickstart §2–§4 a mano). **El agente se detuvo antes de T070–T072 a la espera de la revisión del usuario.**
- **Despliegue (T070–T076):** `/speckit-analyze` y `/speckit-converge`, dry-run, `db push`, PR y merge, celular
  real, evidencia y PR de cierre.
- Diferidos a convergencia (research R18): el ajuste manual de stock no escribe `stock_movements`; subpedidos
  pendientes de un puesto sin comerciante solo los cancela el cliente; expiración de pendientes (008+009).
- Hallazgos MEDIUM/LOW de `/speckit-analyze` sin tocar: SC-001 (3 toques): su prueba e2e es la T068a del Bloque C; el contrato
  `openapi.yaml` dice `[.,]` en la cantidad y el esquema acepta ambos.

## Cómo reanudar

- `pnpm test:infra:up` (Docker de pruebas: PostgreSQL 54329, Redis 63799). Un solo proceso de e2e a la vez:
  el `globalSetup` recrea la BD y pisaría otra ejecución.
- Un archivo: `npx vitest run --config ./vitest.config.e2e.ts test/<archivo>` (desde `apps/api`);
  `pnpm test:e2e -- <archivo>` ejecuta todo. La suite completa tarda ~7 min.
- Ayudas de pruebas nuevas: `test/setup/pedidos-sql.ts` (SQL directo) y `test/setup/pedidos.ts` (por API).
