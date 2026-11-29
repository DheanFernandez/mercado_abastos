# Especificación de funcionalidad: Pago único del pedido con Mercado Pago, envío, expiración y reembolsos

**Rama**: `008-pago-mercadopago`

**Creada**: 2026-11-17

**Estado**: Borrador

**Entrada**: descripción del usuario: "Spec 008: Pago único del pedido con Mercado Pago Checkout Pro (Sandbox), tarifa de
envío, expiración de pedidos no pagados y reembolsos automáticos. Modo rápido, sin clarify; lo menor abierto va a
Supuestos. Prepara la Spec 009 (repartidor), que NO se implementa aquí."

**Referencias**: ficha maestra (RB-01, RB-02, RB-03), specs 005+006 (pedidos, subpedidos, estados, stock, idempotencia,
auditoría), spec 001 (roles, errores uniformes), constitución (principios III, IV, VII, VIII, IX, X, XI, XII).

## Clarifications

### Decisiones tomadas por el usuario (2026-11-17, modo rápido; no hay ronda de clarify)

1. **Integración**: Checkout Pro clásico (preferencia de pago + notificaciones de tipo "payment") con redirección.
   Quedan descartados Bricks, Checkout API, "Checkout Pro con Orders" y split/marketplace OAuth. Las credenciales
   viven solo en el servidor; el navegador solo recibe la URL de pago a la que redirigir.
2. **Una preferencia por pedido**: un ítem por subpedido (título "Puesto <código> – <n> productos") más un ítem
   "Envío"; referencia externa = id del pedido; URL de notificación pública; URLs de retorno a la pantalla "Resultado
   del pago"; retorno automático solo si fue aprobado; vencimiento = creación del pedido + `PAGO_EXPIRACION_MIN`. Se
   guarda el identificador de la preferencia y, si el cliente pulsa "Pagar" otra vez en un pedido no expirado, se
   reutiliza la misma preferencia.
3. **Envío**: monto fijo por pedido (`ENVIO_TARIFA_FIJA`, por defecto 5.00), guardado como copia fija (snapshot) en el
   pedido (`costo_envio`) e incluido en el total pagado. Campos nuevos para la Spec 009: `costo_envio`,
   `repartidor_id` (vacío) y, por subpedido, `monto_liquidacion = subtotal − comisión`. Comisión de plataforma
   `PLATAFORMA_COMISION_PCT` (por defecto 0), copia fija por subpedido.
4. **Estado de pago** del pedido: `NO_APLICA` (pedidos antiguos), `PENDIENTE_PAGO`, `PAGADO`, `RECHAZADO_PAGO` (último
   intento rechazado; puede reintentar mientras no expire), `EXPIRADO`, `REEMBOLSADO_PARCIAL`, `REEMBOLSADO`. Las
   transiciones ocurren solo en el servidor, de forma atómica y con auditoría.
5. **Visibilidad**: el comerciante no ve ni puede actuar sobre subpedidos de pedidos que nunca se pagaron
   (`PENDIENTE_PAGO`, `RECHAZADO_PAGO`, `EXPIRADO`, y `REEMBOLSADO` sin pago aplicado). Sí conserva su **historial**: los
   subpedidos de pedidos pagados (`PAGADO`, `REEMBOLSADO_PARCIAL`) y los de pedidos pagados que luego se reembolsaron por
   completo (`REEMBOLSADO` con pago aplicado) siguen en su bandeja con su estado y la etiqueta "Reembolsado" (de solo
   lectura). _Ajuste del usuario, 2026-11-29._ El cliente ve su pedido `PENDIENTE_PAGO` con botón "Pagar" y contador de
   expiración.
6. **Notificación de pago (webhook)**: endpoint público que valida la firma (HMAC-SHA256 con secreto compartido sobre
   el manifiesto `id:[data.id];request-id:[x-request-id];ts:[ts];`, comparación en tiempo constante; inválida → 401),
   responde 200 rápido, **no confía en el cuerpo** (consulta el pago en Mercado Pago y usa esa respuesta como verdad) y
   exige referencia externa = pedido existente, moneda PEN y monto = total del pedido; si no cuadra, no marca pagado y
   audita la incidencia. _Aclaración del plan (2026-11-17):_ "responder 200 rápido" significa sin trabajo pesado: el aviso
   se procesa en la misma petición (una consulta a Mercado Pago y una transacción corta) y se responde 200 al
   terminar; si Mercado Pago no está disponible se responde 503 para que reintente, y el aviso queda sin procesar.
7. **Idempotencia**: cada pago de Mercado Pago y cada notificación (por su identificador de petición) se registran una
   sola vez; reprocesar no cambia nada. Un pago aprobado adicional para un pedido ya pagado se reembolsa por completo
   de forma automática.
8. **Verificación sin webhook**: el cliente dueño puede pedir "verificar pago"; el servidor busca en Mercado Pago por
   referencia externa y aplica la misma lógica idempotente. La pantalla "Resultado del pago" lo llama al volver y
   consulta cada 3 s hasta 30 s.
9. **Expiración**: pedidos `PENDIENTE_PAGO` o `RECHAZADO_PAGO` con más de `PAGO_EXPIRACION_MIN` (30) pasan a `EXPIRADO`;
   sus subpedidos pasan a `CANCELADO` con motivo "Pago no realizado" y el stock se devuelve. Se ejecuta de forma
   programada cada 5 min y de forma perezosa al consultar/pagar. Un pago aprobado que llega para un pedido expirado se
   reembolsa por completo y el pedido queda `REEMBOLSADO`.
10. **Reembolsos**: al rechazar (comerciante) o cancelar (cliente, desde PENDIENTE) un subpedido de un pedido pagado, se
    reembolsa el subtotal de ese subpedido. Si todos los subpedidos terminan rechazados/cancelados, se reembolsa
    también el envío. Cada reembolso se registra (subpedido o pedido, monto, estado SOLICITADO/COMPLETADO/FALLIDO,
    identificador en Mercado Pago). Si el proveedor falla, queda FALLIDO y el admin puede reintentar.
    _Aclaración del plan (2026-11-17):_ el estado de pago del pedido pasa a `REEMBOLSADO_PARCIAL`/`REEMBOLSADO` cuando el
    reembolso se **completa** en Mercado Pago, no al solicitarlo; mientras tanto el pedido conserva su estado y el
    reembolso es visible como SOLICITADO/FALLIDO. Lo mismo vale para el reembolso total de un pedido expirado.
11. **Seguridad**: webhook sin sesión pero con firma y límite de peticiones por IP; crear preferencia y verificar pago
    con límite por usuario; pedido ajeno → 404 (igual que 005); el token de acceso nunca se expone; no se guardan
    datos de tarjeta.
12. **Variables nuevas** (secretos sin valor por defecto; el arranque falla si faltan con `MP_MODO=sandbox`):
    `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_NOTIFICATION_URL`, `FRONT_URL_PAGO_RESULTADO`,
    `MP_MODO=sandbox|deshabilitado`, `PAGO_EXPIRACION_MIN=30`, `ENVIO_TARIFA_FIJA=5.00`, `PLATAFORMA_COMISION_PCT=0`,
    `PAGOS_RL_WEBHOOK`.
13. **Errores nuevos**: `PEDIDO_NO_PAGABLE` (409), `PEDIDO_EXPIRADO` (409), `PAGO_PROVEEDOR_NO_DISPONIBLE` (502,
    tiempo máximo 10 s hacia Mercado Pago), `FIRMA_WEBHOOK_INVALIDA` (401).
14. **Pantallas por rol**: cliente → "Pagar con Mercado Pago" (confirmación y Mis pedidos), "Resultado del pago"
    (aprobado / rechazado con reintento / pendiente), etiqueta de estado de pago y reembolsos en el detalle;
    comerciante → solo pedidos pagados y "Marcar LISTO" directo; admin → columna de estado de pago en Pedidos y lista de
    reembolsos FALLIDOS con "Reintentar".
15. **Pruebas**: unitarias de firma (válida / marca de tiempo alterada / secreto incorrecto) y de transiciones;
    integración contra la base real con el proveedor simulado (aprobado, rechazado y reintento, duplicado, monto
    incorrecto, pago tras expiración, reembolso parcial, reembolso total, fallo de reembolso); concurrencia (aviso y
    verificación simultáneos → un solo cambio); e2e hasta la redirección con el proveedor simulado; prueba manual en
    producción con usuarios y tarjetas de prueba, evidencias en `docs/evidencias/008-produccion/`.
16. **Flujo objetivo del comerciante** (parte del prompt, fuera de la lista numerada): solo con pedido `PAGADO` ve su
    subpedido; PENDIENTE → LISTO directo (ACEPTADO opcional "En preparación", por compatibilidad); rechazo desde
    PENDIENTE o ACEPTADO con motivo → reembolso automático; ENTREGADO por el comerciante hasta la Spec 009.

### Requisito previo constitucional (hallado por `/speckit-analyze`, 2026-11-17)

- La constitución fija "Pagos V1: Yape/Plin directos al repartidor; sin pasarela bancaria" y exige que "validar pago"
  sea idempotente mediante `Idempotency-Key`. Esta spec introduce una pasarela (Mercado Pago, solo Sandbox) y un
  webhook que no puede enviar esa cabecera. Antes de implementar hace falta una **enmienda MINOR de la constitución** y
  un ADR (tareas T007a y T007b), aprobados por el usuario; la idempotencia de pagos se define por el identificador
  único del proveedor (y `Idempotency-Key` donde el cliente inicia la operación). **Resuelto el 2026-11-29**: enmienda
  1.1.0 de la constitución y `docs/arquitectura/adr/ADR-009-pasarela-mercado-pago.md`. Además: con `NODE_ENV=production`,
  `MP_MODO=deshabilitado` hace fallar el arranque.

### Decisión del usuario sobre el supuesto de cancelación (2026-11-17)

- **Cancelar un pedido no pagado = expiración anticipada**: pedido `EXPIRADO`, subpedidos `CANCELADO` con motivo
  "Cancelado por el cliente", stock devuelto, sin reembolso. Si después llega un pago aprobado de ese pedido, se
  reembolsa por completo de forma automática (misma lógica que un pedido expirado) y el pedido queda `REEMBOLSADO`.

## Escenarios de usuario y pruebas _(obligatorio)_

### Historia 1 - El cliente paga una sola vez todo el carrito multivendedor (Prioridad: P1)

El cliente confirma su carrito (varios puestos). El pedido se crea con el stock reservado y el estado de pago
`PENDIENTE_PAGO`; se le redirige a Mercado Pago, paga una sola vez el total (productos de todos los puestos + envío) y
vuelve a la pantalla "Resultado del pago", donde ve el pedido `PAGADO`.

**Por qué esta prioridad**: sin cobro no hay ingreso ni compromiso del cliente; es el núcleo de la spec.

**Prueba independiente**: con un carrito de 2 puestos, confirmar, simular en el proveedor un pago aprobado por el
total y comprobar que el pedido queda `PAGADO` en menos de 1 minuto, aunque la notificación no llegue.

**Escenarios de aceptación**:

1. **Dado** un carrito de 2 puestos, **cuando** el cliente confirma, **entonces** se crea un pedido `PENDIENTE_PAGO`
   con total = subtotales + envío, el stock queda reservado y se le entrega la dirección de pago.
2. **Dado** un pedido `PENDIENTE_PAGO`, **cuando** el proveedor confirma un pago aprobado con el monto correcto,
   **entonces** el pedido pasa a `PAGADO` y se audita.
3. **Dado** que la notificación no llega, **cuando** el cliente vuelve a "Resultado del pago", **entonces** la
   pantalla verifica el pago por su cuenta, consulta cada 3 s hasta 30 s y muestra el resultado.
4. **Dado** un pago rechazado, **cuando** vuelve a la pantalla, **entonces** el pedido queda `RECHAZADO_PAGO` y se
   ofrece reintentar mientras no expire, reutilizando la misma preferencia.
5. **Dado** un pago aprobado por un monto, moneda o referencia que no cuadra, **cuando** se procesa, **entonces** el
   pedido NO se marca pagado y se audita una incidencia.

---

### Historia 2 - Notificaciones del proveedor seguras e idempotentes (Prioridad: P1)

El proveedor avisa de cada pago. El sistema verifica la firma, consulta el estado real del pago y aplica el cambio una
sola vez, aunque el aviso se repita o llegue a la vez que la verificación del cliente.

**Por qué esta prioridad**: protege el dinero; un aviso falso o repetido no puede alterar pedidos.

**Prueba independiente**: enviar avisos con firma válida, con marca de tiempo alterada y con secreto incorrecto; repetir
un aviso válido y lanzar aviso y verificación simultáneos.

**Escenarios de aceptación**:

1. **Dado** un aviso con firma inválida, **cuando** llega, **entonces** se responde 401 `FIRMA_WEBHOOK_INVALIDA` y no
   cambia nada.
2. **Dado** un aviso válido ya procesado, **cuando** se repite, **entonces** no hay ningún cambio nuevo.
3. **Dado** un aviso y una verificación simultáneos del mismo pago, **cuando** se procesan, **entonces** ocurre un
   único cambio de estado.
4. **Dado** un segundo pago aprobado para un pedido ya `PAGADO`, **cuando** se procesa, **entonces** se reembolsa por
   completo ese pago duplicado.
5. **Dado** exceso de avisos desde una misma IP, **cuando** supera el límite, **entonces** se rechazan por límite de
   peticiones.

---

### Historia 3 - Expiración de pedidos no pagados y devolución de stock (Prioridad: P1)

Un pedido sin pagar no retiene stock indefinidamente: tras el tiempo límite expira, sus subpedidos se cancelan con el
motivo "Pago no realizado" y el stock vuelve al puesto.

**Por qué esta prioridad**: sin ella, pedidos abandonados bloquean el inventario.

**Prueba independiente**: crear un pedido, adelantar el reloj más allá del límite y comprobar `EXPIRADO`, subpedidos
`CANCELADO` y stock devuelto en ≤ 35 min.

**Escenarios de aceptación**:

1. **Dado** un pedido `PENDIENTE_PAGO` o `RECHAZADO_PAGO` con más de 30 min, **cuando** corre la expiración programada o
   alguien lo consulta/intenta pagar, **entonces** pasa a `EXPIRADO` y el stock se devuelve.
2. **Dado** un pedido expirado, **cuando** el cliente intenta pagar, **entonces** recibe `PEDIDO_EXPIRADO` (409).
3. **Dado** un pedido expirado, **cuando** llega un pago aprobado tardío, **entonces** se reembolsa por completo y el
   pedido queda `REEMBOLSADO`.

---

### Historia 4 - El comerciante solo trabaja pedidos pagados (Prioridad: P2)

El comerciante solo ve subpedidos de pedidos pagados. Puede pasar PENDIENTE → LISTO directamente (ACEPTADO es un paso
opcional "En preparación"), rechazar desde PENDIENTE o ACEPTADO con motivo, y, hasta la Spec 009, marcar ENTREGADO.

**Por qué esta prioridad**: evita preparar mercadería que nadie pagó.

**Prueba independiente**: con un pedido sin pagar y otro pagado, comprobar que el comerciante ve solo el pagado y que
puede marcarlo LISTO sin pasar por ACEPTADO.

**Escenarios de aceptación**:

1. **Dado** un pedido nunca pagado (sin pagar, expirado o cancelado antes de pagar), **cuando** el comerciante lista o
   abre su subpedido, **entonces** no aparece (404 si accede por id); y **dado** un pedido pagado y luego reembolsado,
   **entonces** su subpedido sigue visible con la etiqueta "Reembolsado".
2. **Dado** un subpedido PENDIENTE de pedido `PAGADO`, **cuando** pulsa "Marcar LISTO", **entonces** pasa a LISTO.
3. **Dado** un subpedido PENDIENTE o ACEPTADO, **cuando** lo rechaza con motivo (≤ 200), **entonces** queda RECHAZADO,
   el stock se devuelve y se solicita el reembolso.

---

### Historia 5 - Reembolsos automáticos y su reintento por el admin (Prioridad: P2)

Al rechazar o cancelar un subpedido de un pedido pagado, el cliente recibe de vuelta el subtotal correspondiente; si
todos los subpedidos quedan sin efecto, también el envío. Si el proveedor falla, el admin lo ve y reintenta.

**Por qué esta prioridad**: protege al cliente y cierra el ciclo del dinero.

**Prueba independiente**: pagar un pedido de 2 puestos, rechazar uno y comprobar un reembolso parcial por su subtotal;
rechazar el otro y comprobar el reembolso del envío y el pedido `REEMBOLSADO`.

**Escenarios de aceptación**:

1. **Dado** un pedido `PAGADO`, **cuando** se rechaza/cancela un subpedido, **entonces** se registra y completa un
   reembolso por su subtotal y el pedido queda `REEMBOLSADO_PARCIAL`.
2. **Dado** que todos los subpedidos quedan rechazados/cancelados, **cuando** se completa el último, **entonces** se
   reembolsa también el envío y el pedido queda `REEMBOLSADO`.
3. **Dado** un fallo del proveedor al reembolsar, **cuando** ocurre, **entonces** el reembolso queda FALLIDO y aparece
   al admin con botón "Reintentar"; al reintentar con éxito pasa a COMPLETADO sin duplicar el reembolso.

---

### Historia 6 - Pantallas de pago, resultado y estado (Prioridad: P2)

El cliente ve "Pagar con Mercado Pago" al confirmar y en Mis pedidos (`PENDIENTE_PAGO`), con contador de expiración; la
pantalla "Resultado del pago" (aprobado / rechazado con reintento / pendiente); etiqueta de estado de pago y reembolsos
en el detalle. El admin ve la columna de estado de pago y la lista de reembolsos FALLIDOS.

**Por qué esta prioridad**: hace usable el flujo en el celular.

**Prueba independiente**: en 375 px, recorrer carrito → botón de pago (hasta la redirección, proveedor simulado) → Mis
pedidos → detalle.

**Escenarios de aceptación**:

1. **Dado** un pedido `PENDIENTE_PAGO`, **cuando** el cliente abre Mis pedidos, **entonces** ve "Pagar" y el tiempo
   restante.
2. **Dado** que el proveedor no responde en 10 s, **cuando** se pide la preferencia, **entonces** se muestra
   `PAGO_PROVEEDOR_NO_DISPONIBLE` y el pedido sigue pagable mientras no expire.
3. **Dado** cualquier pantalla nueva, **cuando** se abre a 360–412 px, **entonces** no hay desplazamiento horizontal.

### Casos límite

- Cliente paga dos veces desde pestañas distintas → el segundo pago aprobado se reembolsa por completo.
- El cliente vuelve del proveedor con pago "pendiente" (p. ej. efectivo/transferencia) → el pedido sigue
  `PENDIENTE_PAGO` y se muestra el estado pendiente; si luego se aprueba antes de expirar, pasa a `PAGADO`.
- El pedido expira justo cuando se aprueba el pago → gana el orden de procesamiento atómico; si ya expiró, reembolso total.
- Cancelación por el cliente de un pedido aún no pagado → expiración anticipada (subpedidos `CANCELADO` con motivo
  "Cancelado por el cliente", stock devuelto, sin reembolso); si luego llega un pago aprobado de ese pedido → reembolso
  total automático y pedido `REEMBOLSADO`.
- `MP_MODO=deshabilitado` → los pedidos nuevos no exigen pago (`NO_APLICA`) y el flujo anterior sigue funcionando.
- Pedidos antiguos con `NO_APLICA` → visibles para el comerciante como hasta ahora; sin pago ni reembolso.
- Reembolso solicitado dos veces para el mismo subpedido (clic doble/reintento) → un solo reembolso efectivo.
- Reintento tras `RECHAZADO_PAGO` → misma preferencia; si el proveedor ya la venció, `PEDIDO_EXPIRADO`.

## Requisitos _(obligatorio)_

### Requisitos funcionales

- **FR-001**: El sistema DEBE crear el pedido con el stock reservado y estado de pago `PENDIENTE_PAGO` al confirmar el
  carrito, e informar al cliente a dónde pagar.
- **FR-002**: El sistema DEBE calcular en servidor, en PEN con 2 decimales, el total = suma de subtotales + costo de
  envío fijo, guardando `costo_envio` como copia fija en el pedido.
- **FR-003**: El sistema DEBE generar una única preferencia de pago por pedido (un ítem por subpedido + un ítem
  "Envío"), con referencia externa = id del pedido, vencimiento coherente con la expiración y URLs de retorno a
  "Resultado del pago", y reutilizarla en pagos posteriores del mismo pedido.
- **FR-004**: El sistema DEBE guardar por subpedido la comisión de plataforma (copia fija) y `monto_liquidacion =
subtotal − comisión`, y reservar `repartidor_id` en el pedido, sin usar estos campos todavía.
- **FR-005**: El sistema DEBE gestionar el estado de pago con los valores `NO_APLICA`, `PENDIENTE_PAGO`, `PAGADO`,
  `RECHAZADO_PAGO`, `EXPIRADO`, `REEMBOLSADO_PARCIAL`, `REEMBOLSADO`, con transiciones válidas únicamente en servidor,
  de forma atómica, y auditadas (ampliando la lista de acciones de auditoría permitidas).
- **FR-006**: El sistema DEBE exponer un endpoint público de notificaciones que valide la firma, responda 200 rápido,
  consulte el pago real al proveedor y no use el cuerpo recibido como verdad.
- **FR-007**: El sistema DEBE marcar `PAGADO` solo si el pago está aprobado, la referencia externa es un pedido
  existente, la moneda es PEN y el monto es igual al total del pedido; en otro caso DEBE auditar una incidencia sin
  marcar pagado.
- **FR-008**: El sistema DEBE registrar cada pago del proveedor una sola vez y cada notificación por su identificador
  de petición, de modo que reprocesar no tenga efecto.
- **FR-009**: El sistema DEBE reembolsar por completo, de forma automática, todo pago aprobado adicional de un pedido
  ya pagado y todo pago aprobado de un pedido expirado (este queda `REEMBOLSADO`).
- **FR-010**: El sistema DEBE permitir al cliente dueño verificar el pago de su pedido contra el proveedor con la misma
  lógica idempotente; un pedido ajeno o inexistente responde 404.
- **FR-011**: El sistema DEBE expirar pedidos `PENDIENTE_PAGO`/`RECHAZADO_PAGO` pasado el tiempo límite (30 min por
  defecto): pedido `EXPIRADO`, subpedidos `CANCELADO` con motivo "Pago no realizado" y stock devuelto, con ejecución
  programada cada 5 min y verificación perezosa al consultar o pagar.
- **FR-012**: El sistema DEBE ocultar al comerciante los subpedidos de pedidos que nunca se pagaron y rechazar sus
  acciones sobre ellos (404). DEBE conservar su historial: los subpedidos de pedidos pagados (incluidos los
  reembolsados total o parcialmente) siguen visibles con su estado y la etiqueta "Reembolsado", en la bandeja y en el
  filtro "Historial"; sobre un pedido reembolsado por completo no se puede actuar.
- **FR-013**: El sistema DEBE permitir al comerciante pasar PENDIENTE → LISTO directamente, mantener ACEPTADO como paso
  opcional, rechazar desde PENDIENTE o ACEPTADO con motivo (≤ 200) y marcar ENTREGADO hasta la Spec 009. Los estados
  finales siguen inmutables.
- **FR-014**: El sistema DEBE solicitar un reembolso por el subtotal del subpedido al rechazarlo (comerciante) o
  cancelarlo (cliente, desde PENDIENTE) en un pedido pagado, y reembolsar además el envío cuando todos los subpedidos
  queden rechazados/cancelados.
- **FR-015**: El sistema DEBE registrar cada reembolso (subpedido o pedido, monto, estado SOLICITADO/COMPLETADO/FALLIDO,
  identificador del proveedor) de forma idempotente, y dejar el pedido en `REEMBOLSADO_PARCIAL` o `REEMBOLSADO`.
- **FR-016**: El sistema DEBE dejar el reembolso en FALLIDO si el proveedor falla y mostrarlo al admin con acción
  "Reintentar" que no duplique reembolsos.
- **FR-017**: El sistema DEBE aplicar límite de peticiones por IP al webhook y por usuario a crear preferencia y
  verificar pago; no DEBE exponer credenciales ni guardar datos de tarjeta.
- **FR-018**: El sistema DEBE responder con los errores uniformes `PEDIDO_NO_PAGABLE` (409), `PEDIDO_EXPIRADO` (409),
  `PAGO_PROVEEDOR_NO_DISPONIBLE` (502, espera máxima 10 s) y `FIRMA_WEBHOOK_INVALIDA` (401).
- **FR-019**: El sistema DEBE validar su configuración de pago al arrancar y fallar de inmediato si faltan los secretos
  con el modo `sandbox`; con `deshabilitado` los pedidos nuevos mantienen `NO_APLICA`.
- **FR-020**: Las pantallas del cliente DEBEN ofrecer "Pagar con Mercado Pago" (confirmación y Mis pedidos), contador de
  expiración, "Resultado del pago" (aprobado / rechazado con reintento / pendiente, con consulta cada 3 s hasta 30 s),
  etiqueta de estado de pago y reembolsos en el detalle; el comerciante, "Marcar LISTO"; el admin, columna de estado de
  pago y lista de reembolsos FALLIDOS con "Reintentar". Todas usables en 360–412 px.
- **FR-021**: Toda transición de pago y todo reembolso DEBEN quedar en auditoría (quién/qué, cuándo, sobre qué).
- **FR-022**: El cliente DEBE poder cancelar un pedido no pagado (`PENDIENTE_PAGO`/`RECHAZADO_PAGO`): se aplica la
  expiración anticipada (subpedidos `CANCELADO` con motivo "Cancelado por el cliente", stock devuelto, sin
  reembolso); un pago aprobado posterior se reembolsa por completo y el pedido queda `REEMBOLSADO`.
- **FR-023 (plan de pruebas)**: La spec DEBE cubrirse con: pruebas unitarias de firma (válida / marca de tiempo
  alterada / secreto incorrecto) y de transiciones de estado de pago; pruebas de integración contra la base real con el
  proveedor simulado (aprobado, rechazado y reintento, duplicado, monto incorrecto, pago tras expiración, pago tras
  cancelación, reembolso parcial, reembolso total con envío, fallo y reintento de reembolso); prueba de concurrencia
  (aviso y verificación simultáneos → un solo cambio); e2e Playwright hasta la redirección con el proveedor simulado; y
  prueba manual en producción con usuarios y tarjetas de prueba, con evidencias en
  `docs/evidencias/008-produccion/`. Las pruebas de reglas llevan su id y no se debilitan.

### Entidades clave

- **Pedido**: gana estado de pago, costo de envío, identificador de preferencia, fecha de expiración y repartidor
  (vacío).
- **Subpedido**: gana comisión (copia fija) y monto de liquidación.
- **Pago**: un pago del proveedor asociado a un pedido (estado, detalle, monto, fechas); único por identificador del
  proveedor.
- **Evento de notificación**: registro único por identificador de petición, para idempotencia.
- **Reembolso**: devolución de dinero ligada a un subpedido o a un pedido completo (monto, estado, identificador del
  proveedor).

## Criterios de éxito _(obligatorio)_

### Resultados medibles

- **SC-001**: Un cliente paga un carrito multivendedor una sola vez y el pedido queda `PAGADO` en menos de 1 minuto tras
  volver del proveedor, incluso si la notificación no llega.
- **SC-002**: En el 100 % de las pruebas ningún pedido queda `PAGADO` con monto distinto al total ni pagado dos veces;
  los avisos repetidos o simultáneos producen un único cambio.
- **SC-003**: El comerciante no ve ningún subpedido de pedidos sin pagar.
- **SC-004**: El stock de pedidos no pagados vuelve al puesto en ≤ 35 min desde su creación.
- **SC-005**: Rechazar un subpedido de un pedido pagado genera, en el entorno de pruebas del proveedor, un reembolso por
  el monto exacto del subtotal; rechazar todos suma el envío.
- **SC-006**: El 100 % de los avisos con firma inválida se rechazan sin efecto alguno.
- **SC-007**: Un reembolso fallido es visible al admin y se resuelve con un solo clic en "Reintentar", sin duplicados.
- **SC-008**: Las pantallas nuevas no presentan desplazamiento horizontal entre 360 y 412 px.

## Supuestos

- Solo se opera contra el entorno de pruebas (sandbox) de Mercado Pago; no hay dinero real ni contracargos.
- Se cobra en PEN y el envío es una tarifa fija por pedido, sin cálculo por distancia ni peso.
- El dinero llega a la cuenta de la plataforma; las liquidaciones a comerciantes se registran en la Spec 009.
- La comisión por defecto es 0 %; `monto_liquidacion` se calcula pero no se usa aún.
- Los pedidos creados antes de esta spec conservan `NO_APLICA` y siguen el flujo anterior.
- Un pago "pendiente" del proveedor (p. ej. efectivo) no cambia el estado hasta su aprobación o la expiración.
- Si el pedido pasa a `REEMBOLSADO_PARCIAL` y luego se entregan los demás subpedidos, el estado de pago no cambia.
- El orden de las notificaciones no está garantizado; el sistema siempre consulta el estado real del pago.
- La expiración programada requiere la extensión de tareas programadas de la base de datos; la verificación perezosa
  cubre su ausencia.
- Fuera de alcance: rol repartidor, estado RECOGIDO, liquidaciones registradas y resumen del admin (Spec 009), split por
  comerciante, facturación SUNAT, pago contra entrega, contracargos y producción con dinero real.
- Prueba manual en producción con usuarios y tarjetas de prueba; evidencias en `docs/evidencias/008-produccion/`.
