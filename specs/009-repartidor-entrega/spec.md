# Especificación de funcionalidad: Repartidor, recojo con liquidación y entrega con PIN

**Rama**: `009-repartidor-entrega`

**Creada**: 2026-11-29

**Estado**: Borrador (modo EXPRESS: sin clarify ni analyze, por decisión del usuario)

**Entrada**: "Spec 009 EXPRESS: Repartidor, recojo con liquidación y entrega con PIN (fusiona las antiguas 007
repartidores, 009 liquidación y 011 delivery)".

**Referencias**: constitución v1.1.0 (principios II, IV, VII, VIII, IX, XI, XII), ADR-009, specs 005+006 (pedidos,
subpedidos, stock), 008 (pago: `payment_status`, `shipping_cents`, `courier_id`, `settlement_cents`, `paid_at`,
reembolsos), ficha maestra RB-01, RB-04, RB-12.

## Clarifications

### Decisiones del usuario (2026-11-29, mensaje de la spec)

1. Modo EXPRESS: specify → plan → tasks → implement en una sola corrida. Pruebas mínimas: unitarias de reglas críticas,
   1 e2e web del camino feliz y 4 de integración (dos repartidores toman el mismo pedido; doble RECOGIDO no duplica
   liquidación; PIN incorrecto; aislamiento entre repartidores). La suite existente debe seguir en verde.
2. El pago real al puesto (Yape/Plin/efectivo) ocurre **fuera del sistema**; el sistema solo registra la liquidación.
3. `ENTREGADO` pasa a ser exclusivo del repartidor (se quita al comerciante).
4. Fuera de alcance: registro/aprobación de repartidores con documentos, GPS/mapas, notificaciones push, CSV,
   calificaciones, peso/precio ajustado.

### Decisiones del agente (supuestos, ver sección Supuestos)

- La dirección del cliente **no existe** en el sistema (no se captura en el checkout); el repartidor ve nombre y
  teléfono del cliente. Capturar una dirección queda como mejora aparte (se informa al usuario).
- El PIN se guarda legible (el cliente debe poder verlo); nunca viaja al repartidor, comerciante ni admin.

## Escenarios de usuario y pruebas _(obligatorio)_

### Historia 1 — El repartidor toma un pedido pagado (Prioridad: P1)

Un repartidor activo abre "Pedidos disponibles", ve los pedidos pagados que nadie ha tomado y toma uno. Dos repartidores
no pueden quedarse con el mismo pedido y nadie puede acumular más de 3 pedidos activos.

**Por qué P1**: sin asignación no hay entrega; es la regla de concurrencia (RB-04) de esta spec.

**Prueba independiente**: con un pedido `PAGADO`, dos repartidores lo toman a la vez: uno recibe 200 y el otro 409
`PEDIDO_YA_ASIGNADO`.

**Escenarios de aceptación**:

1. **Dado** un pedido `PAGADO` (o `REEMBOLSADO_PARCIAL` con subpedidos vivos) sin repartidor, **cuando** un repartidor
   lo toma, **entonces** queda asignado a él, deja de aparecer en "Disponibles" y aparece en "Mis entregas".
2. **Dado** un pedido ya tomado, **cuando** otro repartidor intenta tomarlo, **entonces** recibe 409
   `PEDIDO_YA_ASIGNADO`.
3. **Dado** un repartidor con 3 pedidos activos, **cuando** intenta tomar otro, **entonces** recibe 409
   `LIMITE_ENTREGAS_ACTIVAS`.
4. **Dado** un pedido sin pagar, expirado, reembolsado por completo o de pago `NO_APLICA`, **cuando** un repartidor lo
   busca, **entonces** no aparece en disponibles y tomarlo responde 404.

---

### Historia 2 — Recojo en el puesto y liquidación (Prioridad: P1)

En "Mis entregas" el repartidor ve la lista de puestos a visitar: código, sector, productos y **monto a pagar al puesto**
(`monto_liquidacion`). Cuando el comerciante marcó el subpedido `LISTO`, el repartidor paga al puesto fuera del sistema
y pulsa "Recogido": el subpedido pasa a `RECOGIDO` y se registra la liquidación en la misma operación.

**Por qué P1**: es el corazón financiero de esta spec: el sistema debe reflejar cuánto se pagó a cada puesto.

**Prueba independiente**: pulsar "Recogido" dos veces (o dos peticiones simultáneas) deja una sola liquidación.

**Escenarios de aceptación**:

1. **Dado** un subpedido `LISTO` de un pedido mío, **cuando** pulso "Recogido", **entonces** pasa a `RECOGIDO` y se crea
   una liquidación (subpedido, puesto, repartidor, monto, fecha).
2. **Dado** un subpedido que aún no está `LISTO` (PENDIENTE o ACEPTADO), **cuando** intento recogerlo, **entonces**
   409 `TRANSICION_INVALIDA` y no hay liquidación.
3. **Dado** un subpedido ya `RECOGIDO`, **cuando** lo recojo otra vez, **entonces** 409 y sigue habiendo una sola
   liquidación.
4. **Dado** un subpedido `RECOGIDO`, **cuando** el comerciante intenta rechazarlo o el cliente cancelarlo, **entonces**
   se rechaza con 409 `TRANSICION_INVALIDA`.
5. **Dado** un subpedido `RECOGIDO`, **cuando** el comerciante abre su bandeja, **entonces** ve "Recogido · pagado
   S/ X" con el monto liquidado.
6. **Dado** un subpedido en cualquier estado, **cuando** el comerciante intenta marcarlo `ENTREGADO`, **entonces** la
   acción ya no existe (409 `TRANSICION_INVALIDA`).

---

### Historia 3 — Entrega con PIN (Prioridad: P1)

Cuando todos los subpedidos no finales del pedido están `RECOGIDO`, el repartidor pulsa "Entregar" e ingresa el PIN de 4
dígitos que el cliente ve en el detalle de su pedido. Con el PIN correcto, los subpedidos pasan a `ENTREGADO`. Tras 5
intentos fallidos la entrega se bloquea hasta que el admin la libere.

**Por qué P1**: prueba de entrega y cierre del flujo.

**Prueba independiente**: PIN incorrecto no entrega y descuenta un intento; el quinto fallo bloquea; el PIN correcto
entrega.

**Escenarios de aceptación**:

1. **Dado** un pedido mío con todos sus subpedidos vivos `RECOGIDO`, **cuando** ingreso el PIN correcto, **entonces**
   todos pasan a `ENTREGADO` y el pedido se deriva `ENTREGADO`.
2. **Dado** un PIN incorrecto, **entonces** 400 `PIN_INCORRECTO` con los intentos restantes y nada cambia.
3. **Dado** 5 PIN incorrectos seguidos, **entonces** la entrega queda bloqueada (423 `ENTREGA_BLOQUEADA`), incluso con el
   PIN correcto, hasta que el admin la libere.
4. **Dado** un pedido con algún subpedido vivo sin recoger, **cuando** intento entregar, **entonces** 409
   `ENTREGA_NO_LISTA`.
5. **Dado** un pedido pagado, **cuando** el cliente abre su detalle, **entonces** ve su PIN de entrega (solo él).
6. **Dado** una entrega confirmada, **entonces** la ganancia del repartidor suma el costo de envío de ese pedido.

---

### Historia 4 — Administración: resumen, liberar y desbloquear (Prioridad: P2)

El admin abre "Resumen" con filtro de fechas: total cobrado, total reembolsado, total pagado a cada puesto, ganancia por
repartidor, pedidos pagados sin repartidor y pedidos atascados (más de 2 h sin recoger). Puede "Liberar asignación" de un
pedido (vuelve a disponible si nada se recogió) y desbloquear una entrega.

**Por qué P2**: control operativo y financiero; no bloquea el flujo principal.

**Prueba independiente**: tras una entrega completa, el resumen muestra cobrado, pagado al puesto y ganancia del
repartidor coherentes con los datos.

**Escenarios de aceptación**:

1. **Dado** pedidos pagados, recogidos y entregados en un rango, **cuando** el admin abre el resumen, **entonces** ve
   los totales del rango (cobrado, reembolsado, liquidado por puesto, ganancia por repartidor).
2. **Dado** un pedido asignado sin ningún subpedido recogido, **cuando** el admin pulsa "Liberar asignación", **entonces**
   vuelve a "Disponibles". Si hay algo recogido, 409 `OPERACION_NO_PERMITIDA`.
3. **Dado** un pedido con la entrega bloqueada, **cuando** el admin la libera, **entonces** el contador de intentos se
   reinicia y el repartidor puede volver a intentar.
4. **Dado** pedidos pagados sin repartidor o pagados hace más de 2 h sin recoger, **entonces** el resumen los lista.

---

### Historia 5 — Roles, menús y aislamiento (Prioridad: P1)

El admin crea usuarios con rol REPARTIDOR (ya posible en Usuarios). El repartidor tiene su menú: Pedidos disponibles, Mis
entregas, Mi perfil, Salir; las pantallas son usables en celular.

**Escenarios de aceptación**:

1. **Dado** un repartidor, **cuando** pide un pedido que no es suyo ni está disponible (o no existe), **entonces** 404
   idéntico (RB-01).
2. **Dado** un repartidor, **entonces** nunca recibe datos de pago (estado de pago, referencias de Mercado Pago, PIN,
   reembolsos, montos del cliente); ve nombre y teléfono del cliente solo en sus pedidos activos.
3. **Dado** un cliente o comerciante, **cuando** llama a un endpoint de repartidor, **entonces** 403.

### Casos límite

- Pedido con subpedidos `CANCELADO`/`RECHAZADO`: no cuentan para "todos recogidos" ni se recogen.
- Un subpedido vivo se rechaza después de que el repartidor tomó el pedido: el pedido sigue; si ya no queda ninguno vivo
  deja de ser activo y de contar en el límite.
- Subpedido que pasa a `RECHAZADO` con pedido pagado: reembolso automático (spec 008) sin cambios.
- Dos "Recogido" simultáneos o doble clic: una sola liquidación (UNIQUE por subpedido y bloqueo de fila).
- Un repartidor suspendido no puede tomar ni operar (las rutas exigen cuenta activa); sus pedidos los libera el admin.
- Pedido ya `ENTREGADO`: no admite más acciones; no se puede liberar.
- Pedidos pagados antes de esta spec: la migración les genera PIN para que sean entregables.

## Requisitos _(obligatorio)_

### Requisitos funcionales

- **FR-001**: El sistema MUST ofrecer a los repartidores la lista de pedidos disponibles: pagados (`PAGADO` o
  `REEMBOLSADO_PARCIAL`), con algún subpedido vivo y sin repartidor asignado.
- **FR-002**: "Tomar pedido" MUST ser atómico (bloqueo de fila): solo un repartidor lo obtiene; el otro recibe 409
  `PEDIDO_YA_ASIGNADO`.
- **FR-003**: Un repartidor MUST tener como máximo `REPARTIDOR_MAX_ACTIVOS` (3 por defecto) pedidos activos; el exceso
  responde 409 `LIMITE_ENTREGAS_ACTIVAS`, también bajo concurrencia.
- **FR-004**: "Mis entregas" MUST listar los pedidos activos del repartidor con, por puesto: código, sector del puesto,
  productos y monto a pagar al puesto (`monto_liquidacion`); además nombre y teléfono del cliente.
- **FR-005**: Existe el estado de subpedido `RECOGIDO`; la transición `LISTO → RECOGIDO` solo la hace el repartidor
  asignado y crea en la misma transacción una liquidación única por subpedido (puesto, repartidor, monto, fecha).
- **FR-006**: Un subpedido `RECOGIDO` MUST NOT poder rechazarse ni cancelarse.
- **FR-007**: `ENTREGADO` MUST ser exclusivo del repartidor: la acción del comerciante desaparece.
- **FR-008**: El comerciante MUST ver "Recogido · pagado S/ X" en sus subpedidos recogidos.
- **FR-009**: Al pagarse un pedido el sistema MUST generar un PIN de 4 dígitos; el cliente lo ve en el detalle de su pedido
  y nadie más.
- **FR-010**: "Entregar" MUST validar el PIN en el servidor, exigir que todos los subpedidos vivos estén `RECOGIDO`, pasar
  todos a `ENTREGADO` de forma atómica y sellar `delivered_at`. 5 intentos fallidos bloquean la entrega hasta que el
  admin la libere; el contador persiste aunque la operación falle.
- **FR-011**: La ganancia del repartidor MUST ser la suma de `shipping_cents` de sus pedidos entregados.
- **FR-012**: El admin MUST disponer de un "Resumen" con filtro de fechas: total cobrado, total reembolsado, total
  pagado a cada puesto, ganancia por repartidor, pedidos pagados sin repartidor y pedidos atascados (>2 h sin recoger).
- **FR-013**: El admin MUST poder "Liberar asignación" (solo si nada está recogido) y desbloquear una entrega.
- **FR-014**: Un repartidor solo accede a pedidos disponibles o propios; cualquier otro responde 404 idéntico al de un id
  inexistente. Nunca recibe datos de pago ni el PIN.
- **FR-015**: Las acciones de tomar, liberar, recoger, liquidar, entregar, bloquear y desbloquear MUST auditarse
  (`audit_log_action_valida` pasa de 62 a 70 acciones, con DROP + ADD de la lista completa).
- **FR-016**: Todas las transiciones nuevas MUST ser funciones SQL con `FOR UPDATE`, `EXECUTE` revocado a
  `anon`/`authenticated`, errores `P0001` traducidos a códigos estables.
- **FR-017**: Menú del repartidor: Pedidos disponibles, Mis entregas, Mi perfil, Salir; pantallas con el estilo actual y
  usables en 360–412 px sin desplazamiento horizontal.

### Entidades clave

- **Pedido (`orders`)**: ya tiene `courier_id`; añade nombre del repartidor y teléfono del cliente (copias fijas al
  tomarlo), fecha de asignación, PIN de entrega, intentos de PIN, bloqueo y fecha de entrega.
- **Subpedido (`sub_orders`)**: nuevo estado `RECOGIDO`.
- **Liquidación (`settlements`)**: un pago registrado al puesto por subpedido: subpedido (único), pedido, puesto,
  repartidor, monto en céntimos, fecha.

## Criterios de éxito _(obligatorio)_

### Resultados medibles

- **SC-001**: Con 2 repartidores tomando el mismo pedido a la vez, exactamente 1 lo obtiene (100 % de las ejecuciones).
- **SC-002**: Por subpedido existe como máximo 1 liquidación, aun con recojos repetidos o simultáneos.
- **SC-003**: Un repartidor completa tomar → recoger → entregar un pedido de 2 puestos en menos de 2 minutos desde el
  celular.
- **SC-004**: Ningún PIN correcto entrega tras el bloqueo y ningún PIN incorrecto entrega (0 falsos positivos).
- **SC-005**: Las respuestas a un repartidor contienen 0 datos de pago.
- **SC-006**: El resumen del admin coincide al céntimo con los pagos, reembolsos, liquidaciones y envíos registrados.
- **SC-007**: Toda la suite existente sigue en verde y las pantallas nuevas son usables en 360–412 px.

## Supuestos

- El rol REPARTIDOR ya existe y el admin ya puede crear usuarios con él (spec 001); no se construye registro público.
- No hay dirección del cliente en el sistema: el repartidor coordina por teléfono. Añadir dirección al checkout es una
  mejora posterior.
- Pedido "activo" para el repartidor: asignado a él y con al menos un subpedido vivo no `ENTREGADO`.
- "Vivo" = no `CANCELADO` ni `RECHAZADO`. El estado derivado del pedido trata `RECOGIDO` como avance en proceso.
- "Atascado" = pagado hace más de 2 h (`PEDIDO_ATASCADO_HORAS`), con algún subpedido vivo que no esté `RECOGIDO` o
  `ENTREGADO`, asignado o no.
- Los pedidos `NO_APLICA` (anteriores al pago o con pago deshabilitado) no son entregables por repartidores; el flujo de
  entrega vale solo para pedidos pagados con Mercado Pago.
- La ganancia del repartidor es el envío íntegro (sin comisión de plataforma sobre el envío).
- El admin no registra pagos a puestos: la liquidación es el registro de lo que el repartidor pagó.
