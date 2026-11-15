# Especificación de funcionalidad: Marketplace público, carrito multivendedor y pedidos

**Rama**: `005-marketplace-pedidos`

**Creada**: 2026-11-15

**Estado**: Aprobada (2026-11-15)

**Entrada**: descripción del usuario: "Spec 005+006 — Marketplace público del cliente + carrito multivendedor y
pedidos. Modo rápido: las decisiones ya están resueltas, no hacer ronda de clarify." (alcance 005: listado de
tiendas, tienda, búsqueda global y detalle de producto; alcance 006: carrito en el cliente, creación de pedido con
descuento atómico de stock, subpedidos por puesto, estados, bandeja del comerciante, listado admin y auditoría).

**Referencias**: ficha maestra (RB-01, RB-02, RB-03, RB-12), spec 001 (roles, auditoría, errores uniformes),
spec 002 (puestos, tiendas, RB-01), spec 003 (productos, categorías globales, imágenes, stock), constitución.

## Clarifications

### Decisiones tomadas por el usuario (2026-11-15, modo rápido; no hay ronda de clarify)

- El marketplace es **público** (sin login) y pensado para móvil de 360 a 412 px.
- El carrito vive **solo en el dispositivo del cliente**; no existe carrito guardado en el servidor.
- El servidor **nunca confía en precios** enviados por el cliente: recalcula con el precio vigente y guarda una
  copia fija (snapshot) en cada ítem.
- El stock se descuenta **al crear el pedido**, todo o nada, sin sobreventa (RB-02, RB-03).
- La entrega es **recojo en el puesto**; el reparto queda fuera de alcance.
- El pago queda **preparado** (campo de estado de pago con valor "no aplica"); no hay cobro ni expiración.
- Se crea el módulo de **inventario** (stock y movimientos) definido en la constitución.

## Escenarios de usuario y pruebas _(obligatorio)_

### Historia 1 - El cliente explora tiendas y productos sin iniciar sesión (Prioridad: P1)

Cualquier visitante ve las tiendas del mercado, entra a una tienda, filtra sus productos por categoría o los busca
por nombre, busca productos en todo el mercado y abre el detalle de un producto.

**Por qué esta prioridad**: es la puerta de entrada de los clientes; sin ella no hay compras.

**Prueba independiente**: sin sesión, abrir el listado de tiendas, entrar a una, buscar "mango" y abrir un
producto; comprobar que solo se ven puestos y productos activos.

**Escenarios de aceptación**:

1. **Dado** puestos activos con comerciante activo y otros inactivos o con comerciante inactivo, **cuando** un
   visitante abre el listado de tiendas, **entonces** ve solo los primeros.
2. **Dado** una tienda con productos activos e inactivos, **cuando** el visitante la abre, **entonces** ve solo los
   activos y puede filtrar por categoría.
3. **Dado** un producto "Plátano de seda", **cuando** el visitante busca "platano" o "PLÁTANO", **entonces** lo
   encuentra (sin distinguir mayúsculas ni tildes), tanto en la tienda como en la búsqueda global.
4. **Dado** una búsqueda global con muchos resultados, **cuando** el visitante pasa de página, **entonces** recibe
   los siguientes resultados sin repetir ni omitir ninguno, y puede combinarla con un filtro de categoría.
5. **Dado** un producto con imágenes, **cuando** abre el detalle, **entonces** ve hasta 3 imágenes (la principal
   primero), el precio en soles (S/), el modo de venta y "Disponible" o "Agotado", sin ver el stock exacto.
6. **Dado** un producto sin imágenes, **cuando** se muestra en listado o detalle, **entonces** aparece un
   marcador genérico.
7. **Dado** un producto inactivo, de un puesto no activo o inexistente, **cuando** se pide su detalle, **entonces**
   la respuesta es 404 NO_ENCONTRADO, idéntica en los tres casos.

---

### Historia 2 - El cliente arma un carrito con productos de varios puestos (Prioridad: P1)

El cliente agrega productos de distintos puestos a un solo carrito, agrupado por puesto, cambia cantidades y quita
productos. El carrito se conserva en su dispositivo.

**Por qué esta prioridad**: es la propuesta de valor: un solo carrito para varios puestos.

**Prueba independiente**: agregar productos de dos puestos, recargar la página y comprobar que el carrito
persiste, agrupado por puesto, con totales correctos.

**Escenarios de aceptación**:

1. **Dado** productos de dos puestos, **cuando** el cliente los agrega, **entonces** el carrito los muestra
   agrupados por puesto con subtotal por puesto y total general.
2. **Dado** un producto por unidad, **cuando** el cliente indica una cantidad no entera o menor que 1, **entonces**
   se rechaza con mensaje claro.
3. **Dado** un producto por kilo, **cuando** el cliente indica menos de 0,25 kg o una cantidad que no es múltiplo
   de 0,25, **entonces** se rechaza con mensaje claro; 0,25, 0,5 y 1,75 son válidas.
4. **Dado** un carrito con productos, **cuando** el cliente recarga la página o vuelve más tarde en el mismo
   dispositivo, **entonces** el carrito sigue ahí.

---

### Historia 3 - El cliente confirma el pedido sin sobreventa (Prioridad: P1)

El cliente con sesión de rol CLIENTE confirma su carrito. El sistema recalcula los precios, descuenta el stock de
todos los ítems en una sola operación indivisible y crea un pedido con un subpedido por puesto.

**Por qué esta prioridad**: es el núcleo del negocio y la regla crítica RB-03.

**Prueba independiente**: confirmar un carrito de 2 puestos y comprobar pedido, 2 subpedidos, snapshots, total y
stock descontado; repetir con stock insuficiente y comprobar que no se descuenta nada.

**Escenarios de aceptación**:

1. **Dado** un cliente con sesión y un carrito válido de 2 puestos, **cuando** confirma, **entonces** se crea un
   pedido con 2 subpedidos en estado PENDIENTE, cada ítem con nombre, precio unitario, modo de venta, cantidad y
   subtotal fijados, el stock descontado y el estado de pago "no aplica".
2. **Dado** una petición con precios manipulados, **cuando** el servidor la procesa, **entonces** ignora esos
   precios y usa el precio vigente del producto.
3. **Dado** un carrito donde al menos un ítem supera el stock, **cuando** el cliente confirma, **entonces**
   recibe 409 STOCK_INSUFICIENTE con la lista de productos afectados y no se descuenta stock de ningún ítem ni se
   crea pedido.
4. **Dado** un producto que pasó a inactivo o cuyo puesto dejó de estar activo, **cuando** el cliente confirma,
   **entonces** recibe 409 OPERACION_NO_PERMITIDA y no se descuenta nada.
5. **Dado** N clientes que compran a la vez el último stock, **cuando** confirman simultáneamente, **entonces**
   tienen éxito exactamente los que caben, el stock nunca es negativo y la suma de descuentos es igual al stock
   inicial menos el final.
6. **Dado** un visitante sin sesión o con rol distinto de CLIENTE, **cuando** intenta crear un pedido, **entonces**
   recibe 401 o 403 respectivamente.

---

### Historia 4 - El comerciante gestiona los subpedidos de su puesto (Prioridad: P1)

El comerciante ve la bandeja de subpedidos de su puesto, la filtra por estado y los acepta, rechaza (con motivo),
marca como listos y como entregados.

**Por qué esta prioridad**: sin ella los pedidos no avanzan.

**Prueba independiente**: con un subpedido PENDIENTE, aceptarlo, marcarlo listo y entregado; con otro, rechazarlo
con motivo y comprobar que el stock vuelve.

**Escenarios de aceptación**:

1. **Dado** subpedidos de varios estados, **cuando** el comerciante filtra por estado, **entonces** ve solo los de
   ese estado de su puesto.
2. **Dado** un subpedido PENDIENTE, **cuando** el comerciante lo acepta, **entonces** pasa a ACEPTADO; luego LISTO
   y luego ENTREGADO, en ese orden.
3. **Dado** un subpedido PENDIENTE, **cuando** el comerciante lo rechaza con motivo, **entonces** pasa a
   RECHAZADO, el stock de sus ítems se devuelve de forma atómica y queda un movimiento de inventario con el motivo.
4. **Dado** un rechazo sin motivo, **entonces** se rechaza la petición con 400.
5. **Dado** una transición inválida (por ejemplo, rechazar un subpedido ACEPTADO o entregar uno PENDIENTE),
   **cuando** se intenta, **entonces** recibe 409 y no cambia nada.
6. **Dado** un subpedido de otro comerciante B, **cuando** el comerciante A lo consulta u opera, **entonces**
   recibe 404 idéntico al de un subpedido inexistente (RB-01).

---

### Historia 5 - El cliente sigue y cancela sus pedidos (Prioridad: P2)

El cliente ve "Mis pedidos" (lista y detalle con el estado por puesto) y puede cancelar un subpedido mientras
esté PENDIENTE.

**Por qué esta prioridad**: da visibilidad y control; el flujo básico funciona sin cancelación.

**Prueba independiente**: crear un pedido, ver su detalle, cancelar un subpedido PENDIENTE y comprobar estado y
stock devuelto.

**Escenarios de aceptación**:

1. **Dado** un cliente con pedidos, **cuando** abre "Mis pedidos", **entonces** ve solo los suyos, con estado
   general derivado de sus subpedidos, y en el detalle el estado de cada puesto.
2. **Dado** un subpedido PENDIENTE, **cuando** el cliente lo cancela, **entonces** pasa a CANCELADO, el stock se
   devuelve de forma atómica y queda un movimiento de inventario con motivo.
3. **Dado** un subpedido ACEPTADO o posterior, **cuando** el cliente intenta cancelarlo, **entonces** recibe 409.
4. **Dado** un pedido de otro cliente, **cuando** se consulta o cancela, **entonces** recibe 404 idéntico al de
   un pedido inexistente.

---

### Historia 6 - El admin supervisa todos los pedidos (Prioridad: P3)

El admin consulta un listado de solo lectura de todos los pedidos del mercado.

**Por qué esta prioridad**: supervisión; no bloquea el flujo de compra.

**Prueba independiente**: con un admin, listar pedidos de varios clientes; comprobar que no hay acciones de
cambio y que otros roles no acceden.

**Escenarios de aceptación**:

1. **Dado** pedidos de varios clientes, **cuando** el admin abre el listado, **entonces** los ve todos con su
   estado, sin poder modificarlos.
2. **Dado** un cliente, comerciante o repartidor, **cuando** intenta acceder al listado admin, **entonces** recibe 403.

---

### Casos límite

- Carrito con el mismo producto agregado dos veces: se combina en una sola línea sumando cantidades válidas.
- Carrito con un producto que ya no existe o cambió de precio: al confirmar se usa el precio vigente y el cliente
  ve el total real en el pedido creado.
- Dos pedidos que incluyen los mismos productos en distinto orden no deben bloquearse entre sí (sin
  interbloqueos).
- Doble toque en "Confirmar": no debe crear dos pedidos por accidente ni descontar dos veces.
- Pedido con un solo puesto: genera un único subpedido.
- Cancelación o rechazo simultáneos sobre el mismo subpedido: solo uno prospera; el stock se devuelve una sola vez.
- Estado general del pedido derivado: todos ENTREGADO → ENTREGADO; todos CANCELADO/RECHAZADO → CANCELADO; mezcla
  → refleja el avance de los subpedidos vigentes.
- Cantidades por kilo con decimales de coma o punto: se interpretan igual y se validan al paso de 0,25.
- Carrito vacío o con cantidad cero: se rechaza con 400.

## Requisitos _(obligatorio)_

### Requisitos funcionales

**Marketplace (público)**

- **FR-001**: El sistema DEBE ofrecer sin login un listado de tiendas con solo los puestos ACTIVOS cuyo comerciante
  esté ACTIVO.
- **FR-002**: El sistema DEBE ofrecer la tienda de un puesto con solo sus productos ACTIVOS, filtrables por
  categoría y buscables por nombre sin distinguir mayúsculas ni tildes.
- **FR-003**: El sistema DEBE ofrecer una búsqueda global de productos activos de puestos activos, con filtro por
  categoría y paginación estable.
- **FR-004**: El detalle de producto DEBE mostrar hasta 3 imágenes (principal primero), precio en soles derivado
  del precio en céntimos, modo de venta y disponibilidad "Disponible" o "Agotado", sin exponer el stock exacto;
  sin imágenes DEBE mostrar un marcador genérico.
- **FR-005**: Un producto inactivo, de un puesto no activo o inexistente DEBE responder 404 NO_ENCONTRADO con
  cuerpo idéntico en los tres casos.
- **FR-006**: Las pantallas públicas y de compra DEBEN ser usables en 360–412 px.

**Carrito**

- **FR-007**: El carrito DEBE guardarse en el dispositivo del cliente, agrupado por puesto, admitiendo productos de
  varios puestos; el servidor no guarda carritos.
- **FR-008**: Las cantidades DEBEN validarse en cliente y servidor: por unidad, enteros ≥ 1; por kilo, mínimo
  0,25 kg y múltiplos de 0,25.

**Pedido**

- **FR-009**: Crear un pedido DEBE requerir sesión con rol CLIENTE.
- **FR-010**: El servidor DEBE ignorar cualquier precio recibido y recalcular con el precio vigente, guardando en
  cada ítem nombre, precio unitario, modo de venta, cantidad y subtotal.
- **FR-011**: El pedido DEBE estructurarse como pedido (cliente, total) → un subpedido por puesto → ítems, con
  entrega por recojo en el puesto.
- **FR-012**: El descuento de stock DEBE ocurrir al crear el pedido, todo o nada para todos los ítems en una única
  operación indivisible, aplicada solo si hay stock suficiente en cada producto, y resistente a interbloqueos entre
  pedidos concurrentes (RB-03).
- **FR-013**: Si algún ítem no alcanza, el sistema DEBE responder 409 STOCK_INSUFICIENTE con la lista de productos
  afectados y no descontar nada.
- **FR-014**: Si algún producto está inactivo o su puesto no está activo al confirmar, el sistema DEBE responder
  409 OPERACION_NO_PERMITIDA y no descontar nada.
- **FR-015**: El pedido DEBE crearse con estado de pago "no aplica", sin cobro ni expiración (preparación para la
  futura spec de pagos).

**Estados**

- **FR-016**: Cada subpedido DEBE seguir PENDIENTE → ACEPTADO → LISTO → ENTREGADO; CANCELADO solo por el cliente
  desde PENDIENTE; RECHAZADO solo por el comerciante desde PENDIENTE y con motivo obligatorio.
- **FR-017**: CANCELADO y RECHAZADO DEBEN devolver el stock de forma atómica una sola vez y registrar un
  movimiento de inventario con motivo.
- **FR-018**: El estado general del pedido DEBE derivarse de sus subpedidos.
- **FR-019**: Toda transición inválida DEBE responder 409 sin cambiar nada.

**Consulta y operación por rol**

- **FR-020**: El cliente DEBE poder ver "Mis pedidos" (lista y detalle con estado por puesto) y cancelar subpedidos
  PENDIENTES; solo accede a los suyos (ajeno → 404 idéntico).
- **FR-021**: El comerciante DEBE ver la bandeja de subpedidos de su puesto, filtrable por estado, y aceptar,
  rechazar, marcar listo y marcar entregado; un subpedido ajeno DEBE responder 404 idéntico (RB-01).
- **FR-022**: El admin DEBE poder listar, solo en lectura, todos los pedidos.

**Inventario y auditoría**

- **FR-023**: Se DEBE crear el módulo de inventario que gestione el descuento, la devolución y los movimientos de
  stock con su motivo, sin que otros módulos toquen sus tablas.
- **FR-024**: El sistema DEBE registrar en auditoría PEDIDO_CREADO, SUBPEDIDO_ACEPTADO, SUBPEDIDO_RECHAZADO,
  SUBPEDIDO_LISTO, SUBPEDIDO_ENTREGADO, PEDIDO_CANCELADO, STOCK_DESCONTADO y STOCK_DEVUELTO, ampliando la lista de
  acciones válidas existente (hoy 40) con estas 8 sin quitar ninguna.
- **FR-025**: Los cambios de esquema DEBEN ser aditivos (sin alterar ni borrar datos existentes) y aplicarse en
  remoto antes de fusionar.

**Idempotencia y límites** (añadido por el plan, 2026-11-15)

- **FR-026**: Confirmar un pedido DEBE ser idempotente: el cliente envía un identificador único por intento de
  confirmación; repetir la misma petición devuelve el pedido ya creado sin descontar stock de nuevo, y usar ese
  identificador con un contenido distinto se rechaza con 409 OPERACION_NO_PERMITIDA.
- **FR-027**: Un pedido admite de 1 a 50 líneas de producto distinto y hasta 100 (unidades o kilos) por línea.

### Entidades clave

- **Pedido**: compra de un cliente; total, estado general derivado, estado de pago ("no aplica" por ahora), fecha.
- **Subpedido**: parte del pedido que corresponde a un puesto; estado, motivo de rechazo o cancelación, subtotal.
- **Ítem de subpedido**: producto comprado; copia fija de nombre, precio unitario, modo de venta, cantidad y
  subtotal.
- **Movimiento de inventario**: registro de cada descuento o devolución de stock, con producto, cantidad, tipo,
  motivo y referencia al subpedido.
- **Carrito (solo cliente)**: líneas de producto y cantidad agrupadas por puesto; no existe en el servidor.
- **Producto, categoría, imagen, puesto, comerciante**: ya existentes (specs 002 y 003), se reutilizan.

## Criterios de éxito _(obligatorio)_

### Resultados medibles

- **SC-001**: Un visitante llega del listado de tiendas al detalle de un producto en 3 toques o menos.
- **SC-002**: Un cliente completa una compra de 2 puestos (desde abrir la tienda hasta pedido creado) en menos de
  3 minutos.
- **SC-003**: Con N clientes comprando a la vez el último stock, el 100 % de las ejecuciones termina con stock
  nunca negativo y suma de descuentos igual a stock inicial menos final.
- **SC-004**: En el 100 % de los intentos con precios manipulados, el total del pedido coincide con el precio
  vigente.
- **SC-005**: El 100 % de los intentos de un comerciante sobre subpedidos ajenos termina en 404 idéntico al de un
  subpedido inexistente.
- **SC-006**: Tras un rechazo o cancelación, el stock del producto vuelve exactamente al valor previo en el 100 %
  de los casos, una sola vez.
- **SC-007**: Los listados y búsquedas públicas muestran resultados en menos de 2 segundos con el catálogo de
  demostración (200 puestos).
- **SC-008**: Todas las pantallas nuevas son usables sin desplazamiento horizontal en 360 y 412 px.
- **SC-009**: El flujo móvil completo (tienda → carrito con 2 puestos → pedido → comerciante acepta → cliente ve
  el estado) se verifica con una prueba de extremo a extremo.

## Supuestos

- Los clientes ya pueden registrarse e iniciar sesión (spec 001); el carrito sin sesión se conserva y se pide
  login solo al confirmar.
- Productos, categorías, imágenes y stock de la spec 003 existen; el ajuste manual de stock se conserva y pasa a
  convivir con el nuevo módulo de inventario.
- Montos en soles con precios en céntimos enteros; moneda única PEN.
- El pedido no tiene pago ni expiración: un pedido PENDIENTE permanece así hasta que el comerciante o el cliente
  actúen (la expiración llega con la spec de pagos 008+009).
- Delivery, repartidor, PIN de entrega y notificaciones quedan fuera de alcance.
- Un subpedido ENTREGADO, CANCELADO o RECHAZADO es final.
- Un cliente puede cancelar solo subpedidos individuales en PENDIENTE; el pedido se considera cancelado cuando
  todos sus subpedidos están cancelados o rechazados.
- Si el carrito guardado contiene productos que ya no se pueden comprar, el cliente lo ve al confirmar (409) y
  puede corregirlo.

### Supuestos añadidos por el plan (2026-11-15)

- **Redondeo:** el subtotal de cada línea es precio unitario × cantidad redondeado al céntimo (la mitad sube; 350 ×
  0,25 = 88; nunca menos de 1 céntimo); el total del pedido es la suma de los subtotales ya redondeados.
- **Disponible/Agotado:** un producto figura "Disponible" si su stock alcanza la cantidad mínima de compra (1 unidad
  o 0,25 kg); con menos, figura "Agotado" aunque el stock no sea cero.
- **Producto inexistente al confirmar:** se trata como no disponible (409 OPERACION_NO_PERMITIDA con la lista de
  productos), igual que uno inactivo; el 404 es solo para el detalle público.
- **Prioridad de errores al confirmar:** primero datos inválidos (400), luego productos no disponibles (409
  OPERACION_NO_PERMITIDA) y por último falta de stock (409 STOCK_INSUFICIENTE); en cada caso se informan todos los
  productos afectados. La respuesta por falta de stock incluye lo solicitado y lo disponible de cada producto
  afectado.
- **Quién ve los subpedidos de un puesto:** los subpedidos pertenecen al puesto; los ve quien es su comerciante en
  ese momento. Un comerciante puede operarlos aunque el puesto se suspenda después, para cerrar los pedidos en curso.
  Si el puesto se queda sin comerciante, los pendientes solo pueden ser cancelados por el cliente (pendiente para la
  convergencia).
- **Pedido ajeno:** un pedido o subpedido que no es del usuario responde 404 idéntico al de uno inexistente (RB-01),
  no 403.
- **Filtro de categorías público:** muestra las categorías con al menos un producto visible, estén activas o no.
- **Auditoría de cancelación:** la cancelación del cliente (por subpedido) se registra como PEDIDO_CANCELADO e indica
  si con ella el pedido quedó cancelado por completo; el stock devuelto y descontado se registra por producto.
- **Comerciante en la bandeja:** ve el nombre del cliente para saber para quién preparar el pedido; no ve su
  correo ni su teléfono.
