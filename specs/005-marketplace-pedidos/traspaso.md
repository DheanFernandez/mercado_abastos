# Traspaso de las specs 005+006 (marketplace-pedidos)

Rama `005-marketplace-pedidos` (2026-11-15), creada desde `main`. Spec, plan y tareas aprobados por el usuario.
`tasks.md` marca **T001–T043 hechas** (Bloque A completo). Quedan los Bloques B y C. Último commit del Bloque A:
`8a03619`. **El agente se detuvo en el checkpoint A a la espera de la revisión del usuario.**

## Estado

- **Bloque A (fases 1–4), hecho:** contratos compartidos, migración, funciones SQL, verificación en Supabase
  real, marketplace público y pedidos por API (camino principal) con auditoría.
- Pruebas: 376 unitarias (api) + las de shared; **592 e2e** en 47 archivos, en verde. `lint`, `build`,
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
- **Límite de peticiones al crear pedido:** por IP (`ORDERS_RL_CREAR`), no por usuario como decía la tarea.
  `LimiteIpGuard` ahora también lee el límite declarado en la clase del controlador y `AuthModule` exporta
  `LIMITE_IP`.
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

- **Bloque B (T044–T056):** matriz exhaustiva de transiciones SQL vs dominio (T044), precio manipulado y
  reglas (T045), RB-01 con 404 idéntico (T047), permisos 401/403 de las 18 operaciones (T048), idempotencia
  incluida la concurrente (T050), concurrencia RB-03 20 sobre stock 5 repetida 10 veces (T052–T053), semilla
  `dev:seed-orders` (T054–T055), medir SC-007 (T055a), actualizar `CLAUDE.md` y `plan-30-dias.md` (T056).
- **Bloque C (T057–T069):** pantallas móviles (leer antes `apps/web/AGENTS.md`), carrito en `localStorage`
  sobre la lógica pura de `@mercado/shared` (`carrito.ts`), e2e `compra-multivendedor` a 375 px.
- **Despliegue (T070–T076):** `/speckit-analyze` y `/speckit-converge`, dry-run, `db push`, PR y merge, celular
  real, evidencia y PR de cierre.
- Diferidos a convergencia (research R18): el ajuste manual de stock no escribe `stock_movements`; subpedidos
  pendientes de un puesto sin comerciante solo los cancela el cliente; expiración de pendientes (008+009).
- Hallazgos MEDIUM/LOW de `/speckit-analyze` sin tocar: SC-001 (3 toques) sin prueba propia; el contrato
  `openapi.yaml` dice `[.,]` en la cantidad y el esquema acepta ambos.

## Cómo reanudar

- `pnpm test:infra:up` (Docker de pruebas: PostgreSQL 54329, Redis 63799). Un solo proceso de e2e a la vez:
  el `globalSetup` recrea la BD y pisaría otra ejecución.
- Un archivo: `npx vitest run --config ./vitest.config.e2e.ts test/<archivo>` (desde `apps/api`);
  `pnpm test:e2e -- <archivo>` ejecuta todo. La suite completa tarda ~7 min.
- Ayudas de pruebas nuevas: `test/setup/pedidos-sql.ts` (SQL directo) y `test/setup/pedidos.ts` (por API).
