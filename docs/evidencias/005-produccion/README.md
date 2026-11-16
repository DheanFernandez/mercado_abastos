# Evidencia de producción de la 005 (T074)

Capturas de la verificación en celular real sobre la URL pública (T074), aportadas por el usuario. Hay un primer
lote (pedido aceptado, productos del comerciante); T074 sigue abierta hasta completar el recorrido.

Nombres sugeridos: `01-portada.png`, `02-tienda.png`, `03-carrito-2-puestos.png`, `04-pedido-creado.png`,
`05-comerciante-acepta.png`, `06-estado-cliente.png`, `07-cancelacion-stock.png`, `08-409-stock.png`.

## Incidente del primer pedido (2026-11-15)

- **Síntoma:** «Confirmar pedido» quedó cargando unos 30 s sin respuesta; tras recargar, el segundo intento
  funcionó rápido. En «Mis pedidos» no hubo pedido duplicado.
- **Diagnóstico:** sin acceso a los logs de Render desde el repositorio; hipótesis por orden de probabilidad en
  `docs/pendientes-005.md` (arranque en frío de Render Free y conexión del pool que el pooler de Supabase ya había
  cerrado). **Confirmar con los logs de Render** (¿llegó `POST /api/v1/orders`?, duración, errores de conexión).
- **Corrección (rama `005-cierre`):** clave de idempotencia persistente por carrito, tiempo límite de 15 s en el
  front con aviso hacia «Mis pedidos», parámetros del pool de PostgreSQL para fallar rápido, y la prueba
  `pedido-respuesta-lenta.spec.ts` (respuesta lenta + recarga + reintento → un solo pedido).
