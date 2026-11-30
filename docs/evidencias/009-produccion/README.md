# Evidencia de producción de la 009 (repartidor, recojo y entrega)

Capturas de la prueba de humo en producción (`mercado-abastos.vercel.app`, API a82f6ce en Render, migración aplicada),
2026-11-29. Van en el orden del flujo.

| Archivo                           | Qué muestra                                                                                                                                                                                  |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `01-pedido-pago-pendiente.png`    | Cliente, «Mis pedidos»: pedido del 29/11/26 8:38 p. m. «Pendiente» / «Pago pendiente», total S/ 5.50 (incluye envío S/ 5.00), cuenta atrás de 25:00 y botón «Abriendo Mercado Pago…»         |
| `02-checkout-sandbox.png`         | Checkout de Mercado Pago Sandbox «¿Cómo quieres pagar?», detalle del pago S/. 5.50                                                                                                           |
| `03-resultado-pago-app.png`       | `/pedidos/{id}/resultado-pago` tras volver de Mercado Pago (`collection_status=approved`): «Pagado», «Pago aprobado»                                                                         |
| `04-cliente-pedido-entregado.png` | Cliente, «Mis pedidos»: el mismo pedido ahora «Entregado» y «Pagado», total S/ 5.50 (envío S/ 5.00), Puesto VERDURAS01                                                                       |
| `05-repartidor-entregado.png`     | Repartidor, «Entregados»: pedido 1FF9AA tomado 29/11/26 8:56 p. m., «Ganas S/ 5.00»; subpedido del Puesto VERDURAS01 (D2), cebolla 0,25 kg, «Pagado al puesto» S/ 0.50; entregado 8:57 p. m. |
| `06-admin-resumen.png`            | Admin, «Resumen» (23/11/2026–29/11/2026): total cobrado S/ 19.50, reembolsado S/ 0.00, pagado a puestos S/ 0.50; JOSE · 1 entrega · S/ 5.00 de ganancia                                      |

Nota: en las capturas 01, 02 y 04 el total es S/ 5.50 (S/ 0.50 de producto + S/ 5.00 de envío), coherente con «Pagado al puesto S/ 0.50»
y «Ganas S/ 5.00» de las capturas 05 y 06. El «Total cobrado S/ 19.50» del resumen suma todos los pagos del rango, no solo este pedido.
