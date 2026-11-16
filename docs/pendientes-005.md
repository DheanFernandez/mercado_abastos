# Pendientes que deja la spec 005+006 (marketplace y pedidos)

Diferidos de `specs/005-marketplace-pedidos/research.md` (R18). Al redactar la spec que los toque,
incorpora cada línea o descártala explícitamente.

- **Ajuste manual de stock sin movimiento (a la convergencia o a los reportes, spec 016):** el ajuste manual
  de la 003 no escribe `stock_movements`; el tipo `AJUSTE` queda reservado en el `CHECK`. Hasta entonces el
  historial de movimientos solo cubre descuentos y devoluciones de pedidos.
- **Subpedidos de un puesto sin comerciante (convergencia):** un subpedido PENDIENTE cuyo puesto se quedó sin
  comerciante solo lo puede cancelar el cliente; ningún otro actor lo mueve (el admin no escribe sobre pedidos).
- **Expiración de pedidos PENDIENTE sin atender y notificaciones (specs 008, 009 y 013):** hoy un subpedido
  pendiente espera indefinidamente a que el comerciante lo acepte o el cliente lo cancele.
- **Carritos de otras versiones:** se descarta cualquier carrito de `localStorage` con `version` distinta;
  no hay migración entre versiones.
- **Límite por usuario con Redis caído:** el límite de crear pedido (por usuario y por IP) se desactiva si
  Redis no responde (degradación aceptada, igual que el de login); la idempotencia y RB-03 no dependen de él.
- **Límite de login por IP (riesgo CGNAT en el mercado):** revisar el límite de login por IP, porque varias
  personas detrás de la misma IP compartida (CGNAT de la red móvil del mercado) podrían bloquearse entre sí;
  evaluar clave IP + correo. Se vio al repetir pruebas de navegador (429 en `/auth/login` desde una sola IP).
- **Incidente «Confirmar pedido» colgado ~30 s (producción, 2026-11-15):** el reintento funcionó y no hubo pedido
  duplicado. Causas probables, sin confirmar con los logs de Render: (1) arranque en frío de Render Free (el plan
  se duerme y tarda hasta ~1 min; los POST no se reintentan en el front); (2) una conexión del pool que el pooler de
  Supabase ya había cerrado por inactividad (`idle_timeout` era 30 s y no había `max_lifetime` ni `keep_alive`
  explícitos). Mitigado en `005-cierre`. **Pendiente:** revisar los logs de esa hora y decidir un ping de
  mantenimiento (o plan sin suspensión) si fue arranque en frío; probar `DB_STATEMENT_TIMEOUT_MS=10000` en Render
  (no verificado contra el pooler: desactivado por defecto) y comprobar `GET /health/ready`.
