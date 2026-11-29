# Investigación: Pago único del pedido con Mercado Pago (spec 008)

Fecha: 2026-11-17. Cada decisión lleva su razón y las alternativas descartadas. Lo que no pude verificar está
marcado **[por verificar en T-A]**.

## R1. Por qué Checkout Pro clásico, sin split ni marketplace

**Decisión:** una preferencia por pedido, cobro a la cuenta de la plataforma, notificaciones `payment` y redirección.
**Razón:**

- El cliente paga **una sola vez** por varios puestos. Un cobro dividido por vendedor exigiría que cada comerciante
  vinculara su cuenta de Mercado Pago (OAuth de marketplace), un pago por puesto y reconciliar parciales: lo opuesto al
  requisito de "un solo pago".
- Con el dinero en una sola cuenta, los reembolsos parciales son una operación estándar sobre un único pago y las
  liquidaciones a comerciantes (Spec 009) son un registro interno (`monto_liquidacion`).
- Checkout Pro redirige: el navegador nunca ve datos de tarjeta (sin alcance PCI propio) ni el token de acceso.
- Bricks y Checkout API exigen formularios propios en la web y manejo del token de tarjeta; "Checkout Pro con Orders"
  es otra API con otro modelo de notificaciones: no aportan nada para el piloto.

**Alternativas descartadas:** Bricks (UI propia), Checkout API (datos de tarjeta), Checkout Pro con Orders (modelo
distinto), split/marketplace (un comerciante = una cuenta vinculada; contradice el pago único).

## R2. SDK oficial `mercadopago` detrás de `PasarelaPagos`

**Decisión:** `mercadopago` **3.6.2** (última estable en npm al 2026-11-17, `engines: node >=18`) usado solo en
`infrastructure/mercadopago-pasarela.ts`. El puerto:

```text
PasarelaPagos
  crearPreferencia(datos)              → { id, initPoint, sandboxInitPoint }
  obtenerPago(mpPaymentId)             → PagoProveedor       // GET /v1/payments/{id}
  buscarPagosPorReferencia(pedidoId)   → PagoProveedor[]     // GET /v1/payments/search?external_reference=
  reembolsar({ mpPaymentId, montoCents | null, claveIdempotencia }) → { mpRefundId }
```

Tres implementaciones: Mercado Pago (SDK), **deshabilitada** (`MP_MODO=deshabilitado`: lanza
`PAGO_PROVEEDOR_NO_DISPONIBLE`) y **memoria** (solo pruebas). Los errores del SDK se traducen a
`PAGO_PROVEEDOR_NO_DISPONIBLE` (502) con tiempo máximo de 10 s (`AbortSignal` o `timeout` del cliente del SDK
**[por verificar en T-A]**). Los montos viajan al proveedor como decimales de 2 cifras (`cents / 100`) y vuelven a
céntimos con `Math.round(x * 100)`.

**Razón:** principio X (el fallo del proveedor no bloquea el resto) y poder probar sin red. **Alternativa:** `fetch`
directo a la API REST: menos dependencia, pero se pierde el mantenimiento del SDK (formatos, cabeceras, cambios de
campos). Se acepta una dependencia a cambio.

## R3. Funciones SQL con `FOR UPDATE` (mismo patrón que `crear_pedido`)

**Decisión:** toda transición de `payment_status`, la expiración y los reembolsos ocurren en funciones `SECURITY
DEFINER` con `search_path` fijo, que bloquean la fila del pedido (`SELECT … FROM orders WHERE id = … FOR UPDATE`) antes
de leer el estado, y registran la auditoría con `auditar_desde_sql`. `REVOKE ALL … FROM PUBLIC` y, si existen,
`anon`/`authenticated`; `GRANT EXECUTE` solo a `service_role` (bloque `DO` condicional como en la 005). Los errores de
negocio son excepciones `P0001` cuyo mensaje es el código y cuyo `DETAIL` es JSON, traducidas por
`errores-funciones.ts`.

| Función                                                             | Qué hace                                                                                                                         |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `crear_pedido` v2                                                   | Como hoy + envío fijo, `payment_status` inicial, `payment_expires_at`, comisión por subpedido. Reemplaza a la v1 (DROP + CREATE) |
| `preparar_pago(pedido, cliente)`                                    | Propiedad (404), expiración perezosa, valida estado pagable; devuelve datos de la preferencia o la ya creada                     |
| `registrar_preferencia(pedido, id, init, sandbox)`                  | Guarda la preferencia solo si no hay otra (la primera gana)                                                                      |
| `registrar_pago(pedido, mp_payment_id, …)`                          | Inserta/actualiza `payments` (idempotente) y aplica la matriz de R5                                                              |
| `registrar_evento_webhook(request_id, mp_payment_id, tipo)`         | `INSERT … ON CONFLICT DO NOTHING`; devuelve si es nuevo o ya procesado                                                           |
| `expirar_pedido(pedido, motivo, actor)` (interna)                   | Subpedidos → `CANCELADO` con motivo, stock devuelto, pedido → `EXPIRADO`                                                         |
| `expirar_pedidos_no_pagados()`                                      | Barrido: `FOR UPDATE SKIP LOCKED`, llama a `expirar_pedido`; devuelve cuántos                                                    |
| `cancelar_pedido_no_pagado(pedido, cliente)`                        | Expiración anticipada pedida por el cliente (motivo "Cancelado por el cliente")                                                  |
| `cambiar_estado_subpedido` v2                                       | + PENDIENTE→LISTO directo, rechazo desde ACEPTADO, visibilidad por pago, crea el reembolso `SOLICITADO` en la misma transacción  |
| `completar_reembolso` / `fallar_reembolso` / `reintentar_reembolso` | Cierran o reabren un reembolso y actualizan `payment_status` (parcial/total)                                                     |

**Razón:** RB-01/RB-03 y el principio IV. **Alternativa descartada:** transiciones en TypeScript con transacciones
largas: ventanas entre comprobar y escribir.

## R4. Firma del webhook: manifiesto y validación

**Cabecera** `x-signature: ts=<epoch>,v1=<hex>` y `x-request-id`. **Manifiesto** (cadena exacta):

```text
id:<data.id>;request-id:<x-request-id>;ts:<ts>;
```

- `data.id` se toma de la **query** (`?data.id=…`) y se pasa **siempre a minúsculas** (decisión del usuario; los de
  pagos son numéricos, así que no cambia). Una fuente comunitaria afirma que el minúsculas es necesario y la
  documentación oficial no lo aclara: se implementa como indica la decisión del usuario y se prueba con ambos casos
  **[por verificar en T-A con una notificación real de Sandbox]**.
- Si falta alguna parte del manifiesto, la parte se omite junto con su `;` (regla de Mercado Pago); en nuestro caso
  los tres existen siempre, y la ausencia de `x-signature`, `x-request-id` o `ts` es firma inválida.
- `HMAC-SHA256(clave = MP_WEBHOOK_SECRET, mensaje = manifiesto)` en hexadecimal; comparación con
  `crypto.timingSafeEqual` sobre buffers del mismo largo (longitud distinta → inválida sin comparar).
- Inválida → 401 `FIRMA_WEBHOOK_INVALIDA`, sin tocar la BD de pagos, con auditoría `WEBHOOK_FIRMA_INVALIDA` (actor
  nulo; sin el cuerpo ni el secreto).
- **Antirrepetición:** además de `UNIQUE(request_id)`, se rechaza un `ts` con más de 10 minutos de antigüedad
  (configurable en código). Un aviso válido repetido es inocuo por idempotencia, pero esto reduce el valor de una
  captura de red.

**Validador del SDK:** no pude confirmar que `mercadopago` 3.6.2 exponga uno. La validación propia son ~15 líneas,
se prueba sin red y evita depender de una API no verificada. **No se necesita el cuerpo crudo** (la firma no lo
cubre), así que no hay que tocar el `body-parser`.

## R5. Flujo del webhook, idempotencia y matriz de decisión

1. Verificar firma (R4) → límite por IP `PAGOS_RL_WEBHOOK`.
2. Solo notificaciones `type=payment` (otras → 200 sin efecto). Sin firma → 401 (no se aceptan avisos IPN antiguos).
3. `registrar_evento_webhook`: `UNIQUE(request_id)`. Si ya está `procesado` → 200 sin hacer nada.
4. **No confiar en el cuerpo:** `obtenerPago(data.id)` al proveedor (≤ 10 s). Si falla → 503 (Mercado Pago
   reintenta; el evento queda sin procesar y se reprocesa).
5. Extraer `external_reference` (pedido), `currency_id`, `transaction_amount`, `status`, `date_approved`. Pedido
   inexistente o referencia inválida → auditoría `PAGO_INCIDENCIA` y 200 (reintentar no lo arregla).
6. `registrar_pago(...)` (transacción con `FOR UPDATE`) aplica la matriz y el evento se marca procesado.
7. Responder 200. **"Rápido":** el proceso es una lectura al proveedor más una transacción corta; no se difiere
   a una cola (ver Complexity Tracking del plan).

**Matriz de `registrar_pago`** (estado del pedido × estado del pago del proveedor). El pago se guarda siempre, una
sola vez por `mp_payment_id`; reprocesarlo con el mismo estado es no-op.

| Pedido                                        | `approved`, monto y moneda correctos                                                                              | `approved`, monto/moneda/referencia mal | `rejected`/`cancelled`                      | `pending`/`in_process`/`authorized` |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------- | ----------------------------------- |
| `PENDIENTE_PAGO` o `RECHAZADO_PAGO`, vigente  | → `PAGADO`                                                                                                        | `PAGO_INCIDENCIA`, sin cambio de estado | `PENDIENTE_PAGO` → `RECHAZADO_PAGO`         | sin cambio (se registra)            |
| vencido por reloj pero aún no barrido         | Si `date_approved ≤ payment_expires_at` → `PAGADO`; si es posterior → expirar y reembolsar total                  | `PAGO_INCIDENCIA`                       | expirar                                     | expirar                             |
| `EXPIRADO` (incluye cancelado por el cliente) | Reembolso **total** automático; `payment_status` → `REEMBOLSADO` al completarse                                   | `PAGO_INCIDENCIA`                       | sin cambio                                  | sin cambio                          |
| `PAGADO` / `REEMBOLSADO_PARCIAL`              | Otro `mp_payment_id` aprobado → reembolso **total de ese pago duplicado** (`PAGO_DUPLICADO`); el mismo id → no-op | `PAGO_INCIDENCIA`                       | sin cambio (un rechazo no revierte un pago) | sin cambio                          |
| `REEMBOLSADO`                                 | Reembolso total del pago nuevo                                                                                    | `PAGO_INCIDENCIA`                       | sin cambio                                  | sin cambio                          |
| `NO_APLICA`                                   | `PAGO_INCIDENCIA` (nunca se cobró este pedido)                                                                    | `PAGO_INCIDENCIA`                       | sin cambio                                  | sin cambio                          |

**Nota de diseño:** un pago aprobado en tiempo pero que llega después de que el barrido expiró el pedido ya no se
puede cumplir (el stock volvió al puesto): se reembolsa. Es la regla de la spec; se documenta para que no sorprenda.

## R6. Reembolsos: bandeja de salida con clave estable

- Al rechazar/cancelar un subpedido de un pedido `PAGADO`/`REEMBOLSADO_PARCIAL`, `cambiar_estado_subpedido` inserta
  en la **misma transacción** una fila `refunds` en `SOLICITADO` (monto = subtotal del subpedido, tipo `SUBPEDIDO`).
  Si ese subpedido era el último vivo, inserta además otra de tipo `ENVIO` por el costo de envío (suma = total).
- Cada fila tiene `idempotency_key uuid` fija, enviada como `X-Idempotency-Key`: reintentar la misma fila no puede
  devolver dos veces el dinero. `UNIQUE` parcial: un reembolso `SUBPEDIDO` por subpedido y uno `ENVIO` por pedido.
- Después del commit, la API (`EjecutarReembolsos`) llama `reembolsar(...)`: éxito → `completar_reembolso` (guarda
  `mp_refund_id`, pasa a `REEMBOLSADO_PARCIAL` o `REEMBOLSADO` según la suma de reembolsos completados contra el
  monto pagado); error → `fallar_reembolso` (código sanitizado, sin texto del proveedor).
- Si el proceso muere entre el commit y la llamada, la fila queda `SOLICITADO`: el admin la ve (más de 2 min sin
  cerrar) y "Reintentar" aplica igual que a `FALLIDO`; el reintento usa la misma clave.
- Reembolso total de pago tardío/duplicado: monto = `transaction_amount` del pago, tipo `TOTAL`/`DUPLICADO`.
- El estado de pago del pedido se actualiza **al completarse** el reembolso (ver Complexity Tracking).
- Es posible reembolsar solo con `transaction_amount` ≥ suma ya reembolsada + monto; el servidor lo comprueba antes
  de llamar al proveedor.

## R7. Expiración y `pg_cron`

**Disponibilidad:**

- **Stack local (Docker `postgres:17-alpine`): no disponible.** Comprobado: la imagen no trae los archivos de
  extensión `pg_cron`. Decisión: `expirar_pedidos_no_pagados()` se prueba por **llamada directa** en los tests,
  adelantando `payment_expires_at` con `UPDATE`.
- **Supabase: disponible en la documentación oficial** (Database → Extensions o `create extension pg_cron`;
  `cron.schedule('nombre', '*/5 * * * *', 'SELECT …')`). En nuestro proyecto lo habilita el usuario en el dashboard de Supabase
  (Database → Extensions); no se consulta desde aquí (decisión del usuario, sin `SUPABASE_DB_URL`).

**Decisión:** migración **aparte y condicionada** `…_pago_cron.sql`: un bloque `DO` que, solo si `pg_cron` está en
`pg_available_extensions`, hace `CREATE EXTENSION IF NOT EXISTS pg_cron` y `cron.schedule('expirar-pedidos-no-pagados',
'*/5 * * * *', 'select public.expirar_pedidos_no_pagados()')` (mismo nombre ⇒ reprogramar actualiza, no duplica). En
local emite un `NOTICE` y no hace nada. Si el proyecto Supabase no permitiera la extensión, el respaldo es la
**verificación perezosa**: toda lectura o pago de un pedido vencido lo expira antes de responder, y `crear_pedido` v2
ejecuta antes un barrido acotado `expirar_pedidos_no_pagados(200)`, de modo que el stock retenido por abandonados se libera
cuando alguien compra. Sin `pg_cron` la garantía de 35 min depende de la actividad (decisión del usuario en la Parada A).

**Cumplimiento de "≤ 35 min":** límite 30 min + barrido cada 5 min = 35 min en el peor caso.

**Perezosa:** `preparar_pago`, `registrar_pago`, el detalle del pedido del cliente y la verificación llaman a
`expirar_pedido` si `payment_expires_at < now()` y el estado es pagable. Un pedido vencido nunca se ve como pagable.

## R8. Visibilidad del comerciante y PENDIENTE → LISTO

- Bandeja y detalle del comerciante: `JOIN orders` con `payment_status IN ('PAGADO','REEMBOLSADO_PARCIAL','NO_APLICA')`
  (`NO_APLICA` conserva el comportamiento anterior para pedidos antiguos y para `MP_MODO=deshabilitado`). Por id → 404
  (idéntico a inexistente, RB-01).
- `cambiar_estado_subpedido` v2 aplica la misma condición **dentro** del bloqueo (sin ventana entre comprobar y
  actuar). Transiciones del comerciante: PENDIENTE→{ACEPTADO, LISTO, RECHAZADO}, ACEPTADO→{LISTO, RECHAZADO},
  LISTO→ENTREGADO (hasta la Spec 009). Cliente: PENDIENTE→CANCELADO solo si el pedido está pagado; en un pedido sin
  pagar cancela con `cancelar_pedido_no_pagado` (todo el pedido).
- `sub_orders_reason_solo_rechazo` (hoy: motivo ⇔ RECHAZADO) **debe cambiar**: el barrido pone `CANCELADO` con motivo
  "Pago no realizado" y la cancelación del cliente "Cancelado por el cliente". Nueva regla: `RECHAZADO` exige motivo;
  `CANCELADO` puede tenerlo; el resto no.
- La máquina del dominio en TypeScript y la función SQL se comparan con la prueba exhaustiva ya existente (005).

## R9. Herramienta de mock HTTP

El repo no usa `nock` ni `msw`. **Decisión:** `msw` 2.x (`setupServer`), que intercepta `fetch` y `http` de Node, para
el test del **adaptador real**. Los tests de integración de la API no necesitan HTTP simulado: usan `PasarelaMemoria`
(inyectada con el mismo patrón que `ALMACEN_IMAGENES` y `EMAIL_SENDER`). **[por verificar en T-A]** qué transporte
usa el SDK 3.6.2; si usara un módulo que `msw` no intercepta, se cambia a `nock` en esa tarea sin afectar el resto.

## R10. Dinero y tarifa

- Se mantiene la convención de la 005: **céntimos** en `bigint` (`total_cents`), PEN. `ENVIO_TARIFA_FIJA` (decimal
  "5.00") se convierte a céntimos al arrancar; `total_cents = Σ subtotales + shipping_cents`.
- `PLATAFORMA_COMISION_PCT` (decimal, 0 a 100) se guarda como **copia fija** en cada subpedido
  (`commission_pct`, `commission_cents = round(subtotal × pct / 100)`, `settlement_cents = subtotal − commission_cents`).
- La comisión no afecta el cobro ni los reembolsos: el cliente paga y recupera sobre subtotales y envío.
- Pedidos existentes: `shipping_cents = 0`, `commission_*` en 0 y `settlement_cents = subtotal_cents` (migración de
  relleno), `payment_status = NO_APLICA`.

## R11. Usuarios de prueba de Mercado Pago (vendedor y comprador)

Solo Sandbox, nunca dinero real. Flujo para la prueba manual (T-C y la preferencia temprana de T-A):

1. En el panel de desarrolladores de Mercado Pago (cuenta real del usuario) crear la **aplicación** (Checkout Pro) y
   copiar las **credenciales de prueba** (`Access Token` de prueba, `TEST-…`) a `apps/api/.env` (ignorado) y a Render.
2. Crear **dos usuarios de prueba** (panel → "Cuentas de prueba"): un **vendedor** (es la cuenta que recibe el dinero;
   sus credenciales de prueba son las que usa la aplicación) y un **comprador** (con el que se paga). Mercado Pago
   les asigna usuario y contraseña; guardarlos fuera del repositorio. Las cuentas de prueba tienen saldo y no mueven
   dinero real.
3. Configurar el **webhook** en el panel (Webhooks → modo de prueba): URL
   `https://<api>/api/v1/payments/webhook`, evento **Pagos**; copiar la **clave secreta** a `MP_WEBHOOK_SECRET`.
   Se puede enviar una notificación de prueba desde el panel.
4. Pagar como **comprador de prueba** en una ventana privada (no con la sesión del vendedor), con las **tarjetas de
   prueba** de Mercado Pago para Perú (aprobada, rechazada por fondos, pendiente) y el titular que indica cada
   escenario (p. ej. `APRO`, `OTHE`, `CONT`).
5. Evidencias en `docs/evidencias/008-produccion/` (capturas y los ids de pago de Sandbox, sin tokens).

**Límite conocido:** `sandbox_init_point` es la URL de redirección con credenciales de prueba; con el access token de
prueba la preferencia devuelve ambas (`init_point` y `sandbox_init_point`). La web redirige a `sandbox_init_point`
en `MP_MODO=sandbox`.

## R12. Variables de entorno

| Variable                                                                                  | Por defecto     | Regla                                                                               |
| ----------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------- |
| `MP_MODO`                                                                                 | `deshabilitado` | `sandbox` \| `deshabilitado`. Con `sandbox`, las cuatro siguientes son obligatorias |
| `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_NOTIFICATION_URL`, `FRONT_URL_PAGO_RESULTADO` | sin valor       | Fail-fast si faltan con `sandbox`; el mensaje solo nombra variables                 |
| `PAGO_EXPIRACION_MIN`                                                                     | 30              | entero ≥ 5                                                                          |
| `ENVIO_TARIFA_FIJA`                                                                       | 5.00            | decimal ≥ 0, 2 decimales                                                            |
| `PLATAFORMA_COMISION_PCT`                                                                 | 0               | decimal de 0 a 100                                                                  |
| `PAGOS_RL_WEBHOOK` / `PAGOS_RL_USUARIO`                                                   | 120/60 / 30/900 | "peticiones/segundos" (como `AUTH_RL_*`)                                            |

`MP_MODO` por defecto `deshabilitado` para que el desarrollo y la CI no necesiten credenciales (la spec lo permite:
secretos sin valor por defecto, obligatorios solo con `sandbox`). **Con `NODE_ENV=production`, `deshabilitado` hace
fallar el arranque** (decisión del usuario): evita crear pedidos sin cobro por una variable olvidada. Producción: se exige además `MP_NOTIFICATION_URL`
con `https`. El token pasa por el `LoggerSeguro` (redacción) y nunca aparece en errores ni en `details`.

## R13. Límites de peticiones

`pagos_webhook` (clave: IP), `pagos_preferencia` y `pagos_verificar` (clave: id de usuario). Se añaden a
`AccionLimitada` y a `RedisLimiteIp`; el guard `LimitePorIp`/`LimitePorUsuario` ya existe. Si Redis cae, se
desactivan como el resto (degradación aceptada en la 001).

## R14. Verificación temprana (Bloque A)

Script `pnpm --filter api pagos:verificar` (patrón de `verificar-pedidos.ts`): (1) en una transacción con
`ROLLBACK` aplica el SQL de la migración sobre Supabase real y comprueba privilegios, `CHECK` y funciones; (2) lista
`pg_available_extensions` para `pg_cron` (solo lectura); (3) con las credenciales de prueba crea **una preferencia
real en Sandbox** de 1 puesto + envío (sin pagarla) y la imprime sin el token. Decisión del usuario (2026-11-29): no se usa `SUPABASE_DB_URL`; la verificación de funciones es contra la BD local y solo la preferencia es real (Sandbox).
