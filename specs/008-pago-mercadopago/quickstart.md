# Guía de validación: spec 008 (pago con Mercado Pago)

Cómo comprobar de punta a punta que la funcionalidad cumple la spec. Contratos en
[contracts/openapi.yaml](contracts/openapi.yaml), tablas y funciones en [data-model.md](data-model.md), decisiones en
[research.md](research.md). Comandos en PowerShell desde la raíz (sin `&&`).

## Requisitos

- Docker en marcha. `pnpm test:infra:up` (pruebas) y/o `pnpm dev:infra:up` (desarrollo local).
- Para la prueba contra Sandbox: credenciales de prueba y cuentas de prueba de Mercado Pago ([research.md](research.md)
  R11). Nada de esto va al repositorio: `apps/api/.env` y `apps/api/.env.supabase` están ignorados.
- Variables nuevas en `apps/api/.env`: `MP_MODO=sandbox`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_NOTIFICATION_URL`,
  `FRONT_URL_PAGO_RESULTADO` (ver `.env.example`). Sin `MP_MODO` el modo es `deshabilitado` y todo funciona como en la 005.

## 1. Pruebas automáticas (sin red)

```powershell
pnpm --filter @mercado/shared build
pnpm test                       # unitarias: firma, estados, montos, entorno
pnpm test:infra:up
pnpm --filter api test:e2e      # integración contra PostgreSQL real con la pasarela simulada
```

Esperado: firma válida / `ts` alterado / secreto incorrecto; aprobado, rechazado y reintento, duplicado, monto
incorrecto, pago tras expiración y tras cancelación, reembolso parcial y total con envío, fallo y reintento de
reembolso, 404 de pedido ajeno, visibilidad del comerciante, y concurrencia webhook vs verificar-pago con **un solo**
cambio. La expiración se prueba llamando directamente a `expirar_pedidos_no_pagados()` (el Docker local no trae
`pg_cron`).

## 2. Verificación temprana contra Supabase real (Bloque A)

```powershell
pnpm --filter api pagos:verificar
```

Aplica la migración dentro de una transacción con `ROLLBACK`, comprueba privilegios (`anon` y `authenticated` no
ejecutan las funciones), lista `pg_available_extensions` para `pg_cron` (solo lectura) y crea **una preferencia
real en Sandbox** (sin pagarla). Requiere `SUPABASE_DB_URL` en `apps/api/.env.supabase`. **Nada se aplica en remoto.**

## 3. Recorrido manual local

1. `pnpm dev:infra:up`, `pnpm dev`, `pnpm dev:seed-orders` (sembrado de la 005).
2. Entrar como cliente de demostración, armar un carrito con 2 puestos y pulsar **Pagar con Mercado Pago**: el pedido
   queda `PENDIENTE_PAGO` con envío 5,00 y contador de expiración; el navegador se redirige a `sandbox_init_point`.
3. Pagar como **comprador de prueba** (ventana privada) con una tarjeta de prueba aprobada. Al volver, "Resultado del
   pago" muestra "Pago aprobado" en menos de 1 min, aunque no llegue el webhook (verificación + sondeo cada 3 s hasta 30 s).
4. Entrar como el comerciante de uno de los puestos: antes del pago no veía el subpedido; ahora aparece y se puede
   **Marcar LISTO** sin pasar por ACEPTADO.
5. Rechazar un subpedido con motivo: en el detalle del cliente aparece el reembolso por el subtotal; al rechazar el
   último, también el envío y el pedido queda `REEMBOLSADO`.
6. Como admin, en **Pedidos** se ve el estado de pago y en **Reembolsos** los FALLIDOS con "Reintentar".

## 4. Webhook en Sandbox

Registrar `https://<api>/api/v1/payments/webhook` (evento Pagos, modo de prueba) y la clave secreta en
`MP_WEBHOOK_SECRET`. Enviar una notificación de prueba desde el panel: con firma correcta responde 200; con una firma
alterada, 401 `FIRMA_WEBHOOK_INVALIDA`. Repetirla no cambia nada.

## 5. Expiración

Con un pedido `PENDIENTE_PAGO`, adelantar `payment_expires_at` y llamar a `select expirar_pedidos_no_pagados()`
(o abrir el pedido: la verificación perezosa lo expira). Esperado: pedido `EXPIRADO`, subpedidos `CANCELADO` con
motivo "Pago no realizado", stock devuelto. En Supabase el barrido lo hace `pg_cron` cada 5 minutos (migración
condicionada de cron).

## 6. e2e y producción

```powershell
pnpm --filter web exec playwright test pago-mercadopago   # a 375 px, hasta la redirección, proveedor simulado
```

Prueba manual en producción con usuarios y tarjetas de prueba; evidencias en `docs/evidencias/008-produccion/`.

## Criterios de salida

SC-001 a SC-008 de la spec, `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm --filter api test:e2e` en verde y diff de
los Bloques A y B revisado por el usuario (pagos, inventario, estados y permisos).
