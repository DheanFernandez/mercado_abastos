# ADR-003: PostgreSQL como fuente de verdad y Redis como acelerador

- **Estado:** Aceptado
- **Fecha:** 2026-10-10 (Redis añadido a la arquitectura el 2026-10-09)
- **Relacionado con:** Constitución, Principios IV y V; RB-02, RB-03, RB-04, RB-12

## Contexto

Las reglas más delicadas del sistema son de integridad bajo concurrencia:

- RB-02 / RB-03: no se puede confirmar más stock del disponible, ni siquiera con pedidos simultáneos.
- RB-04: un repartidor no puede quedar asignado a dos pedidos a la vez.

Además, hay operaciones frecuentes (catálogo), reservas temporales con expiración, trabajos en segundo
plano (notificaciones, IA) y WebSocket repartido entre varias instancias. Todo eso pide un almacén rápido
en memoria, pero sin que la corrección del sistema dependa de él.

## Decisión

**PostgreSQL (Supabase) es la única fuente de verdad. Redis (Upstash) solo acelera.**

| Dato                                                           | Dónde vive                         | Si se pierde de Redis          |
| -------------------------------------------------------------- | ---------------------------------- | ------------------------------ |
| Usuarios, puestos, productos, stock, pedidos, pagos, auditoría | PostgreSQL                         | — (nunca vive solo en Redis)   |
| Catálogo del marketplace en caché                              | Redis                              | Se vuelve a leer de PostgreSQL |
| Reserva temporal del repartidor (con TTL)                      | Redis + confirmación en PostgreSQL | Se vuelve a reservar           |
| Colas de notificaciones, IA y expiraciones (BullMQ)            | Redis                              | Se reintenta                   |
| Contadores de rate limiting                                    | Redis                              | Se reinicia el contador        |
| Pub/sub del adaptador WebSocket                                | Redis                              | El cliente se reconecta        |

### Reserva atómica de stock (RB-02, RB-03)

Se verifica y se descuenta en una sola instrucción, dentro de la transacción del pedido:

```sql
UPDATE inventario
SET disponible = disponible - :cantidad,
    reservado  = reservado  + :cantidad
WHERE producto_id = :producto_id
  AND disponible >= :cantidad;
-- 0 filas afectadas = stock insuficiente → se revierte toda la transacción
```

Como la condición y la actualización ocurren en la misma sentencia, dos pedidos concurrentes no pueden
leer el mismo stock y descontarlo dos veces. La base de datos actúa además como red de seguridad:

```sql
CHECK (disponible >= 0), CHECK (reservado >= 0)
-- claves foráneas, y UNIQUE en el código de pedido
```

### Asignación de repartidor (RB-04)

1. Un candado con expiración en Redis (`SET ... NX PX`) marca la reserva temporal mientras el repartidor
   decide.
2. La confirmación se hace con una actualización condicional en PostgreSQL:
   `UPDATE repartidor SET estado = 'RESERVADO' ... WHERE id = :id AND estado = 'DISPONIBLE'`.
3. Si Redis falla o el candado expira, el paso 2 sigue impidiendo la doble asignación.

### Migraciones

Todo cambio de esquema se hace con una migración versionada en `supabase/migrations` (Supabase CLI).
No se hacen cambios manuales en producción.

## Alternativas consideradas

- **Bloqueo optimista con columna `version`:** sirve, pero necesita reintentos en la aplicación. El
  `UPDATE` condicional es más simple para este caso.
- **`SELECT ... FOR UPDATE` y luego `UPDATE`:** también es correcto, pero bloquea filas más tiempo y
  necesita dos idas a la BD. Queda como opción para casos con lógica más compleja.
- **Llevar el stock en Redis (DECR atómico):** es muy rápido, pero el dato oficial quedaría en un
  almacén volátil, en contra del Principio V.
- **Prescindir de Redis:** es viable para el catálogo, pero no ofrece colas fiables, TTL de reservas ni
  pub/sub entre instancias sin sumar otras piezas.

## Consecuencias

- ✅ La corrección no depende de Redis: si se vacía, el sistema es más lento, pero no se equivoca.
- ✅ RB-03 y RB-04 se pueden probar con pruebas de concurrencia (`tests/concurrencia/`).
- ⚠ Hay que invalidar la caché del catálogo cuando cambian el precio o el stock (por evento o TTL corto).
- ⚠ Dos almacenes que operar. El plan gratuito de Upstash limita los comandos diarios (ver ADR-005).
