# Pase visual final (AyacuchoMarket)

Capturas de todas las pantallas de los 4 roles (público, cliente, comerciante, repartidor, admin), a 375 px y en escritorio (1280 px).

- `antes/`: estado anterior al pase visual (rama `main`).
- `despues/`: estado con el nuevo estilo.

Nombre de archivo: `<375|escritorio>-<rol>-<pantalla>.png`. Incluye `cliente-carrito-direccion` (campo «Dirección y referencia»), `repartidor-mis-entregas` y `admin-resumen`.

Se generan con `pnpm --filter web capturas:ui` (API y web en marcha; `CAPTURAS_DIR=antes|despues`).
Los estados con datos de entregas (pedidos pagados y asignados) no se fotografían aquí: `/entregas` se ve en su estado vacío.

Todo el estilo vive en `apps/web/src/app/globals.css` (tokens `@theme`).
