# Checklist de despliegue: pago con Mercado Pago (spec 008)

> Solo **Sandbox**: nada de dinero real (spec 008, fuera de alcance). Estado: **preparado, sin ejecutar**. Ningún paso de
> esta lista se hizo en producción; cada uno lo autoriza el usuario en el momento (CLAUDE.md, tareas T079 a T081).

## 0. Orden recomendado (y por qué)

Render redespliega **solo** al fusionar a `main` (`autoDeploy: true`, `branch: main`), y la API **no arranca** con
`MP_MODO=sandbox` si faltan sus variables (arranque fallido a propósito, FR-019). Por eso el orden importa:

| #   | Paso                                                                                  | Quién   | Reversible                        |
| --- | ------------------------------------------------------------------------------------- | ------- | --------------------------------- |
| 1   | Habilitar `pg_cron` en Supabase (Database → Extensions) — **ya hecho**                | usuario | sí                                |
| 2   | Comprobar el webhook en el panel de Mercado Pago (URL y clave secreta) — **ya hecho** | usuario | sí                                |
| 3   | Cargar las variables nuevas en **Render** (sección 1)                                 | usuario | sí                                |
| 4   | `supabase db push` de las dos migraciones (sección 3)                                 | usuario | no (ver rollback, sección 5)      |
| 5   | Fusionar la PR a `main` → Render despliega la API → Vercel despliega la web           | usuario | sí (redeploy del commit anterior) |
| 6   | Guion de pruebas manuales (sección 4)                                                 | usuario | —                                 |

El paso 3 va **antes** que el 5: sin las variables, el despliegue automático falla al arrancar (la API anterior sigue
sirviendo, pero el despliegue queda en rojo). El paso 4 va antes que el 5: la API nueva necesita las columnas y funciones.

## 1. Variables

### Render (servicio `mercado-api`)

`render.yaml` ya las declara, pero **las `sync: false` no se copian solas a un servicio existente: hay que cargarlas a mano en
el dashboard** (Environment).

| Variable                   | Valor de ejemplo                                              | Secreto | Notas                                                                                                                       |
| -------------------------- | ------------------------------------------------------------- | :-----: | --------------------------------------------------------------------------------------------------------------------------- |
| `MP_MODO`                  | `sandbox`                                                     |   no    | En producción **no puede** ser `deshabilitado` (la API no arranca)                                                          |
| `MP_ACCESS_TOKEN`          | `APP_USR-…` (credencial de **prueba** del vendedor de prueba) | **sí**  | Del panel de desarrolladores → tu aplicación → Credenciales de prueba. Nunca al repositorio                                 |
| `MP_WEBHOOK_SECRET`        | _(clave secreta del webhook del panel)_                       | **sí**  | Webhooks → modo de prueba → "Clave secreta"                                                                                 |
| `MP_NOTIFICATION_URL`      | `https://mercado-api.onrender.com/api/v1/payments/webhook`    |   no    | **https** obligatorio. La MISMA URL registrada en el panel (evento **Pagos**)                                               |
| `FRONT_URL_PAGO_RESULTADO` | `https://mercado-abastos.vercel.app/pedidos`                  |   no    | Origen de la web + `/pedidos`; la API añade `/<pedido>/resultado-pago`. Con https público Mercado Pago admite `auto_return` |
| `PAGO_EXPIRACION_MIN`      | `30`                                                          |   no    | Mínimo 5. Para probar la expiración sin esperar se puede bajar a 5 (ver sección 4)                                          |
| `ENVIO_TARIFA_FIJA`        | `5.00`                                                        |   no    | Soles, 2 decimales                                                                                                          |
| `PLATAFORMA_COMISION_PCT`  | `0`                                                           |   no    | 0 a 100                                                                                                                     |
| `PAGOS_RL_WEBHOOK`         | `120/60`                                                      |   no    | Peticiones/segundos por IP                                                                                                  |
| `PAGOS_RL_USUARIO`         | `60/900`                                                      |   no    | Por usuario; la pantalla de resultado consulta hasta ~11 veces por visita                                                   |

Las ya existentes (`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `SUPABASE_*`, `CORS_ORIGINS`, `APP_WEB_URL`, `ORIGIN_SECRET`,
`EMAIL_*`, `COOKIE_SECURE`, `ALMACEN_IMAGENES`, `STORAGE_BUCKET`) **no cambian**. `PORT` y `NODE_ENV=production` los pone Render.

### Vercel (web)

**Ninguna variable nueva.** La web no habla con Mercado Pago ni conoce sus credenciales: solo redirige a la dirección de pago que le
devuelve la API. Siguen siendo necesarias las de siempre: `API_ORIGIN` (URL de Render), `ORIGIN_SECRET` (el mismo valor que en
Render) y `ENABLE_EXPERIMENTAL_COREPACK=1`.

### Comprobaciones previas (solo lectura)

```sql
-- En el SQL Editor de Supabase
select extname, extversion from pg_extension where extname = 'pg_cron';   -- debe devolver 1 fila
select count(*) from orders;                                               -- anotar: no debe cambiar tras el push
```

Registro del webhook en Mercado Pago: URL `https://<api>.onrender.com/api/v1/payments/webhook`, evento **Pagos**, y la clave secreta
copiada en `MP_WEBHOOK_SECRET`. El botón "Simular notificación" del panel debe dar **200** (firma válida) en los logs de Render.

## 2. Riesgo de la ventana entre `db push` y el despliegue (cambio de firma de `crear_pedido`)

**Conclusión: la API vieja NO se rompe en esa ventana.** No hace falta conservar la firma antigua.

| Qué cambia en la base                                                                    | ¿Rompe a la API vieja?                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crear_pedido(uuid, uuid, jsonb, jsonb)` se elimina y se crea con 8 parámetros           | **No.** Los 4 nuevos (`p_envio_cents`, `p_expira_min`, `p_comision_pct`, `p_con_pago`) tienen valor por defecto, así que la llamada de 4 argumentos de la API vieja resuelve a la función nueva, con `p_con_pago = false`: el pedido nace `NO_APLICA`, sin envío y sin pago, **exactamente como hoy** |
| `cambiar_estado_subpedido` se reemplaza con la misma firma                               | **No.** Devuelve un campo más (`reembolsos`) que la API vieja ignora; en un pedido `NO_APLICA` no crea reembolsos                                                                                                                                                                                     |
| Columnas nuevas en `orders` y `sub_orders` (con `DEFAULT`) y `settlement_cents` generada | **No.** Drizzle de la API vieja solo selecciona las columnas que conoce; las `INSERT` de la 005 siguen siendo válidas (no se inserta `settlement_cents`, que es generada)                                                                                                                             |
| `CHECK` `orders_payment_status_valido` ampliado y `sub_orders_reason_por_estado`         | **No.** Más permisivos que los anteriores para todo lo que la API vieja escribe                                                                                                                                                                                                                       |
| `audit_log_action_valida` de 48 a 62 acciones                                            | **No.** Solo añade valores                                                                                                                                                                                                                                                                            |

Comprobado: las pruebas de la 005 que llaman a `crear_pedido` con **4 argumentos** (`pedidos-crear-sql`, `pedidos-concurrencia`,
`pedidos-esquema`, `pedidos-estado-sql`…) pasan contra la migración nueva, y `pagos-funciones-sql` ("sin pago el pedido nace
NO_APLICA") cubre esa llamada de forma explícita.

Lo que **sí** ocurre en la ventana (aceptable, solo Sandbox): los pedidos creados por la API vieja entre el `db push` y el
despliegue quedan `NO_APLICA` (sin cobro) y el comerciante los ve como siempre. Para acortarla: haz el `db push` y fusiona
inmediatamente después, en horas sin tráfico.

**Lo contrario sí rompería**: desplegar la API nueva **antes** del `db push` (faltarían columnas y funciones → 500 en todo pedido).
Por eso el orden de la sección 0.

El `DROP FUNCTION` + `CREATE FUNCTION` toma un bloqueo breve sobre la función; hazlo sin pedidos en curso (segundos).

## 3. Dry-run de las migraciones (sin aplicar)

Ejecutado el 2026-11-29 contra el proyecto vinculado (`mercado-abastos`, **solo lectura**; el CLI crea un rol temporal de login):

```powershell
supabase db push --remote --dry-run
```

```
DRY RUN: migrations will *not* be pushed to the database.
Would push these migrations:
 • 20261129060421_pago_mercadopago.sql
 • 20261129060500_pago_cron.sql
```

- **Orden correcto**: primero `pago_mercadopago`, luego `pago_cron` (la marca de tiempo de la segunda es posterior).
- **Solo esas dos están pendientes**: las cuatro anteriores ya están aplicadas en producción.
- Además se probó el mismo orden contra una base local con datos de la 005 (`pedidos-esquema`, SC-009: los datos previos
  quedan intactos al aplicar las migraciones posteriores) y `pagos:verificar` (funciones, privilegios y recorrido completo).
- Para aplicar de verdad (**solo con aprobación**): `supabase db push --remote`, y después comprobar:

```sql
select jobname, schedule, active from cron.job order by jobname;
-- esperado: expirar-pedidos-no-pagados | */5 * * * * | t   y   purgar-webhook-events | 0 3 * * * | t
select count(*) from orders;                       -- igual que antes
select payment_status, count(*) from orders group by 1;   -- todo NO_APLICA
select p.proname from pg_proc p where p.proname in ('registrar_pago','expirar_pedidos_no_pagados','preparar_pago');
```

## 4. Guion de pruebas manuales en producción (Sandbox)

**Preparación.** Dos ventanas: una **normal** (admin y comerciantes) y una **privada** (comprador de prueba; no mezcles su sesión
de Mercado Pago con la del vendedor). Usuarios de prueba de Mercado Pago creados antes (vendedor y comprador, ver research R11).
Un comerciante de la plataforma con puesto y productos con stock (o los del seed). Abre los **logs de Render** en otra pestaña.

**Datos de pago de prueba.** Tarjetas y titulares de prueba de Mercado Pago: el titular decide el resultado (`APRO` aprobado,
`OTHE` rechazo general, `CONT` pendiente). Valores habituales: Mastercard `5031 7557 3453 0604`, vencimiento `11/30`, CVV `123`,
documento `12345678`. _Esos valores están publicados para Argentina; la tabla de **Perú** no se pudo confirmar desde aquí: usa la
vigente en la documentación de Mercado Pago ("Tarjetas de prueba" de Checkout Pro) antes de empezar._

### A. Pago aprobado (APRO)

1. Cliente: añade productos de **2 puestos** al carrito → "Confirmar pedido" → "Sí, confirmar". Esperado: redirige a Mercado Pago
   (`sandbox.mercadopago.com.pe`) y el pedido en "Mis pedidos" está **Pago pendiente** con cuenta regresiva y total = subtotales + S/ 5.00.
2. En Mercado Pago paga con el comprador de prueba, titular **APRO**.
3. Vuelve a la web (botón "Volver al sitio" o automático): pantalla **"Resultado del pago"** → "Pago aprobado" en menos de 1 minuto.
4. Detalle del pedido: etiqueta **Pagado**.
5. Comerciante de cada puesto: el subpedido **aparece** (antes no estaba) y "Marcar listo" funciona directamente.
6. **Webhook** (ver D): comprobar que llegó con firma válida.

### B. Pago rechazado (OTHE) y reintento

1. Cliente: nuevo pedido → paga con titular **OTHE**. Esperado: en "Resultado del pago" → "Pago rechazado" y botón **Reintentar el pago**.
2. Los comerciantes **no** ven el pedido.
3. Pulsa "Reintentar el pago" → vuelve a Mercado Pago **con la misma preferencia** (misma URL) → paga ahora con **APRO** → "Pago aprobado".

### C. Expiración sin esperar 30 minutos

Elige **una** de las dos:

- **Rápida (recomendada)**: crea un pedido y **no lo pagues**. En el SQL Editor de Supabase:
  ```sql
  update orders set payment_expires_at = now() - interval '1 minute'
   where id = '<id del pedido>' and payment_status = 'PENDIENTE_PAGO';
  select public.expirar_pedidos_no_pagados();     -- o espera ≤ 5 min a que lo haga pg_cron; o solo abre el pedido (expiración perezosa)
  ```
  Esperado: el pedido pasa a **Pago vencido**, sus subpedidos quedan `CANCELADO` con "Pago no realizado", el stock vuelve (comprobar en el
  puesto) y el comerciante nunca lo vio.
- **Natural**: pon `PAGO_EXPIRACION_MIN=5` en Render (mínimo permitido), crea el pedido y espera 5 minutos más el barrido de `pg_cron`
  (≤ 5 min). **Devuelve la variable a `30` al terminar.**

Comprobar que `pg_cron` corre: `select status, start_time from cron.job_run_details order by start_time desc limit 5;`.

### D. Rechazo de un subpedido pagado → reembolso parcial

1. Con un pedido **pagado** de 2 puestos (A), el comerciante del puesto B pulsa "Rechazar" con un motivo.
2. Esperado: en el detalle del cliente aparece el reembolso por el **subtotal exacto** de ese puesto, estado "Devuelto"; el pedido queda
   **Reembolso parcial**; el puesto B sigue en el **Historial** del comerciante con la etiqueta **Reembolsado**.
3. En el panel de Mercado Pago (cuenta vendedor de prueba) el pago muestra la devolución parcial por ese monto.
4. Si el comerciante del puesto A también rechaza: se devuelve además el **envío** y el pedido queda **Reembolsado** (total pagado).
5. Si un reembolso queda **FALLIDO**: Admin → **Reembolsos** → "Reintentar" (una sola devolución en Mercado Pago).

### E. Comprobar en los logs de Render que el webhook llegó con firma válida

- **Log de la petición** (una línea por petición, sin cabeceras ni cuerpo): `POST /api/v1/payments/webhook 200 <ms>ms ip=… req=…`.
  Un aviso con firma mala sale como `… 401 …`. Mercado Pago llama desde sus IP, **no** desde Vercel.
- **Prueba definitiva en la base** (un evento solo se guarda DESPUÉS de validar la firma):
  ```sql
  select request_id, mp_payment_id, topic, received_at, processed_at, result
    from webhook_events order by received_at desc limit 5;
  -- processed_at no nulo y result = 'APLICADO' (o 'NO_OP' si ya estaba aplicado) → llegó firmado y se procesó
  select action, details, occurred_at from audit_log
   where action in ('PAGO_APROBADO','PAGO_RECHAZADO','WEBHOOK_FIRMA_INVALIDA') order by occurred_at desc limit 10;
  ```
- **Firma inválida a propósito** (opcional): `curl -X POST "https://<api>/api/v1/payments/webhook?data.id=1&type=payment" -H "x-signature: ts=1,v1=00" -H "x-request-id: x"`
  → **401** `FIRMA_WEBHOOK_INVALIDA`, y aparece `WEBHOOK_FIRMA_INVALIDA` en `audit_log` (sin la firma ni el secreto).
- Si Render estaba **dormido** (plan gratuito) el primer aviso puede tardar o perderse: Mercado Pago reintenta y, aun así, la pantalla de
  resultado aplica el pago por su cuenta (`verificar-pago`), así que el pedido queda pagado igual en menos de 1 minuto.

**Criterio de salida** (SC-001 a SC-008): pago aprobado y pedido `PAGADO` en < 1 min aunque no llegue el webhook; ningún pedido pagado dos
veces ni con otro monto; el comerciante no ve pedidos sin pagar; el stock sin pagar vuelve en ≤ 35 min; el reembolso parcial coincide con el
subtotal; capturas e ids de pago de Sandbox (sin tokens) en `docs/evidencias/008-produccion/`.

## 5. Rollback

- **API**: en Render → Deploys → "Rollback" al despliegue anterior. Es seguro porque la API vieja funciona con el esquema nuevo (sección 2).
  No se puede "apagar" el pago con `MP_MODO=deshabilitado` en producción: la API no arrancaría (a propósito).
- **Cron**: `select cron.unschedule('expirar-pedidos-no-pagados'); select cron.unschedule('purgar-webhook-events');`
- **Base**: las migraciones son aditivas salvo el reemplazo de `crear_pedido` y de dos `CHECK`; no se revierten. Si hiciera falta, una migración
  nueva (no una edición de la aplicada).
- **Mercado Pago**: quitar la URL del webhook en el panel deja de enviar avisos; la pantalla de resultado sigue aplicando pagos por `verificar-pago`.

## Paso manual B7 (spec 011): nombre de la tienda y regreso desde Mercado Pago

El nombre que Mercado Pago muestra en «te llevaremos a …» y el botón «Volver al sitio» se configuran **a mano** en el panel de
Mercado Pago Developers (no hay código que lo cambie). Pasos y verificación: `specs/011-rediseno-interfaz-web/quickstart.md`, sección 7.
