# Plan de implementación: Repartidor, recojo con liquidación y entrega con PIN

**Rama**: `009-repartidor-entrega` | **Spec**: [spec.md](spec.md) | **Modo**: EXPRESS (sin clarify ni analyze)

## Resumen

Se extiende el módulo `orders` (dueño de `orders`, `sub_orders`) con el flujo del repartidor. Toda transición es una
función SQL con `FOR UPDATE` (patrón 005/008). Un módulo nuevo no hace falta: la constitución ya lista `delivery` y
`couriers`, pero las tablas son de `orders` y un módulo separado tendría que tocarlas. Se mantiene en `orders`
(sub-carpeta `entregas`) y se justifica en Complexity Tracking.

## Constitution Check

| Principio                      | Estado                                                                                                                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I SDD                          | Spec, plan y tareas antes del código (modo EXPRESS por decisión del usuario)                                                                                                                                    |
| II Monolito modular            | Código en `orders/{domain,application,infrastructure,presentation}`; `domain/` sin framework. El total cobrado/reembolsado lo da `payments` por un caso de uso exportado (no se leen sus tablas desde `orders`) |
| III Backend única puerta       | Toda regla (tomar, límite, recoger, PIN) vive en funciones SQL y casos de uso                                                                                                                                   |
| IV PostgreSQL fuente de verdad | Asignación con `FOR UPDATE` + bloqueo advisory por repartidor (límite); liquidación `UNIQUE(sub_order_id)`                                                                                                      |
| V/VI                           | Sin Redis ni estado en proceso                                                                                                                                                                                  |
| VII Contratos                  | Esquemas Zod en `@mercado/shared`; errores `{statusCode, code, message, details}`; recoger y entregar idempotentes                                                                                              |
| VIII Estados auditados         | `RECOGIDO` en la máquina; 8 acciones de auditoría nuevas (62 → 70)                                                                                                                                              |
| IX Seguridad                   | Roles por guard; ajeno → 404; el PIN nunca sale hacia repartidor/comerciante/admin; 5 intentos                                                                                                                  |
| XI Pruebas                     | Las 4 de integración + unitarias + 1 e2e web, por decisión del usuario                                                                                                                                          |
| XII Móvil primero              | Pantallas del repartidor diseñadas a 360–412 px                                                                                                                                                                 |

### Complexity Tracking

- Sin módulo `delivery` separado: leería/escribiría `orders` y `sub_orders` (viola II). Si crece, se extrae con un
  puerto de lectura de `orders`.
- Las funciones SQL `tomar_pedido`, `recoger_subpedido`, `entregar_pedido`, `liberar_pedido`, `desbloquear_entrega`
  amplían la excepción aprobada (frontera atómica) a la asignación y la entrega; **requiere aprobación del usuario**
  (CLAUDE.md: cambios de estados/permisos se revisan explícitamente).

## Modelo de datos (migración `20261130000000_repartidor_entrega.sql`)

- `sub_orders.status` admite `RECOGIDO` (CHECK reemplazado).
- `orders` añade: `courier_name text`, `customer_phone text` (copias fijas al tomar), `assigned_at timestamptz`,
  `delivery_pin char(4)` (`CHECK ~ '^[0-9]{4}$'`), `pin_attempts integer NOT NULL DEFAULT 0` (`0..5`),
  `pin_locked_at timestamptz`, `delivered_at timestamptz`; índice parcial `orders_disponibles_idx` y
  `orders_repartidor_idx (courier_id, assigned_at)`.
- Trigger `orders_generar_pin` (BEFORE INSERT/UPDATE): genera el PIN al pasar a PAGADO; relleno de pedidos ya pagados.
- Tabla `settlements` (liquidaciones): `id`, `sub_order_id` UNIQUE, `order_id`, `stall_id`, `stall_code`, `stall_name`,
  `courier_id`, `amount_cents > 0`, `created_at`. RLS sin políticas.
- `audit_log_action_valida`: 62 → 70 con DROP + ADD de la lista completa. Acciones nuevas: `PEDIDO_TOMADO`,
  `PEDIDO_LIBERADO`, `SUBPEDIDO_RECOGIDO`, `LIQUIDACION_REGISTRADA`, `PEDIDO_ENTREGADO`, `ENTREGA_BLOQUEADA`,
  `ENTREGA_DESBLOQUEADA`, `PIN_INCORRECTO`.

### Funciones SQL (SECURITY DEFINER, `search_path` fijo, `EXECUTE` solo `service_role`)

| Función                                                       | Efecto                                                                                                                                                                |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tomar_pedido(pedido, repartidor, max, ctx)`                  | Bloquea el repartidor (advisory) y el pedido; 404 si no es pagado/vivo; 409 `PEDIDO_YA_ASIGNADO`; 409 `LIMITE_ENTREGAS_ACTIVAS`; idempotente para el mismo repartidor |
| `recoger_subpedido(sub, repartidor, ctx)`                     | Solo el asignado; `LISTO → RECOGIDO` + liquidación única                                                                                                              |
| `entregar_pedido(pedido, repartidor, pin, max_intentos, ctx)` | Todos los vivos `RECOGIDO`; PIN; devuelve `resultado` (no lanza) para persistir intentos                                                                              |
| `liberar_pedido(pedido, admin, ctx)`                          | Solo si nada `RECOGIDO`/`ENTREGADO`                                                                                                                                   |
| `desbloquear_entrega(pedido, admin, ctx)`                     | Reinicia intentos y bloqueo                                                                                                                                           |
| `cambiar_estado_subpedido` v3                                 | Quita `ENTREGAR` del comerciante; el resto igual                                                                                                                      |

## API (`/api/v1`)

Repartidor (`@Roles('REPARTIDOR')`): `GET /me/deliveries/available`, `GET /me/deliveries`, `GET /me/deliveries/{orderId}`,
`POST /me/deliveries/{orderId}/take`, `POST /me/deliveries/{orderId}/sub-orders/{subOrderId}/pickup`,
`POST /me/deliveries/{orderId}/deliver` (`{ pin }`). Admin: `GET /admin/summary?from&to`,
`POST /admin/orders/{orderId}/release`, `POST /admin/orders/{orderId}/unlock-delivery`. Se elimina
`POST /me/sub-orders/{id}/deliver`. El detalle del pedido del cliente añade `deliveryPin`; el subpedido añade
`settledCents` (solo comerciante).

## Web

Grupo `(repartidor)`: `/entregas/disponibles`, `/entregas`, `/entregas/[orderId]`. Admin: `/admin/resumen`. Cliente: PIN en
el detalle. Comerciante: "Recogido · pagado S/ X" y sin botón Entregar. Menú por rol en `nav-rol`.

## Pruebas

Unitarias (dominio de entrega, transiciones, estado derivado, auditoría); integración: las 4 pedidas, más ajustes a las
existentes que citaban `ENTREGAR` del comerciante o "62 acciones" (cambio de contrato, no debilitamiento); 1 e2e web del
camino feliz.

## Despliegue

Orden: merge → `supabase db push` (migración nueva) → variables (`REPARTIDOR_MAX_ACTIVOS`, opcional) → API → web.
Solo con aprobación del usuario.
