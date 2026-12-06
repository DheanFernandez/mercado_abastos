# Guía de validación (quickstart): spec 011

Prueba manual de punta a punta y comandos de verificación. Los contratos están en [contracts/openapi.yaml](contracts/openapi.yaml)
y el esquema en [data-model.md](data-model.md).

## Requisitos previos

- Docker Desktop encendido (PostgreSQL 54320 y Redis 63790 locales; `pnpm dev` los levanta).
- Node 24 y pnpm 11; dependencias instaladas (`pnpm install`).
- Imágenes que aporta el usuario en `apps/web/public/images/hero/` y `categorias/<slug>.jpg` (créditos en `docs/creditos-imagenes.md`); las que falten se ven con el reemplazo (color + icono).
- Mercado Pago en Sandbox con `apps/api/.env` configurado (solo para la prueba con pago real; los e2e usan MP simulado).

## 1 · Preparar datos (PowerShell, desde la raíz)

```powershell
pnpm dev:seed-market     # sectores, 200 puestos y comerciantes
pnpm dev:seed-catalog    # categorías (con slug, imagen y orden) y productos
pnpm dev:seed-orders     # cliente demo, stock y productos de ABA-01 (--volumen: ~5 000 productos)
pnpm dev                 # web en :3000, API en :4000
```

Comprobar: `GET http://localhost:4000/health/ready` → PostgreSQL y Redis `ok`.

## 2 · Recorrido del cliente (360 px y 1280 px)

1. **Cabecera**: una sola barra fija con logo, Inicio, Catálogo, Carrito y Mis pedidos; invitado ve Ingresar / Crear cuenta. En 360 px:
   logo + carrito + hamburguesa que abre un panel.
2. **Inicio** (`/`): carrusel de 3 imágenes (avanza cada 6 s; pausa; flechas y puntos con teclado; sin movimiento con
   "reducir movimiento" activado), buscador, 3 beneficios, categorías en círculos con imagen, "Recién llegados" (8), "¿Cómo funciona?".
3. **Búsqueda y categoría**: escribir `platano` en el buscador → `/catalogo?q=platano`; volver y elegir una categoría
   → `/catalogo?categoria=<slug>`. En ≤ 3 clics desde Inicio: categoría → "Agregar" (SC-001).
4. **Catálogo**: cambiar "Ordenar por" (Más recientes, Precio menor, Precio mayor, Nombre A–Z); la URL cambia y recargar
   conserva el estado; "N productos" es el total; "Cargar más" no repite productos; buscar `PLÁTANO` y `platano` da lo mismo.
5. **Agregar**: el botón pasa a selector de cantidad; un producto sin stock muestra "Agotado" deshabilitado.
6. **Carrito** (`/carrito`): tarjetas por puesto con nombre comercial o "Puesto <código>", resumen con subtotal, **envío S/ 5.00 y
   total**; "Vaciar carrito" pide confirmación; sin textos técnicos.
7. **Entrega**: ingresar dirección y referencia; el botón dice "Pagar con Mercado Pago · S/ X" con el mismo X del resumen.
8. **Pago** (Sandbox, tarjeta de prueba aprobada): al volver, "Confirmando tu pago…" y luego el **ticket** con `AYM-XXXXXX`, "Pago
   aprobado", dirección, envío, total, badge "Modo de prueba · sin dinero real" y PIN siempre visible ("Dale este PIN al repartidor"). Tiempo total < 1 min.
9. **Detalle por puesto**: stepper Pagado → Preparando → Listo → Recogido → Entregado con la hora de cada paso; "Cancelar este puesto"
   es pequeño, abre confirmación y solo aparece cuando la regla actual lo permite. "Guardar ticket" imprime solo el ticket.
10. **Mis pedidos** (`/pedidos`): "En curso" y "Anteriores", filas con código, fecha, n.º de puestos, **una sola etiqueta**, total.
    Un pedido sin pagar muestra la cuenta regresiva y "Pagar" en la misma fila.

## 3 · Otros roles

| Rol         | Comprobar                                                                                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comerciante | En Mi puesto, "Nombre comercial del puesto" (= nombre de la tienda, 2–60); lo ve el cliente en catálogo y carrito; si es igual al código → "Puesto <código>"; el puesto de otro comerciante → 404 |
| Repartidor  | Botones grandes a 360 px; tomar → recoger → entregar con PIN sin cambios; etiqueta igual a la del cliente                                                                                         |
| Admin       | Categorías: cambiar imagen y orden → el catálogo público lo refleja al instante; Pedidos: buscar `AYM-…` (o parte)                                                                                |

## 4 · API (con `curl`/Swagger en `http://localhost:4000/api/docs`)

```powershell
# Catálogo: 400 por parámetro inválido, total y orden
curl "http://localhost:4000/api/v1/marketplace/products?orden=inexistente"      # → 400 VALIDACION
curl "http://localhost:4000/api/v1/marketplace/products?categoria=frutas&orden=precio_asc&limit=24"            # incluye total; usar nextCursor en ?after=
# Cotizar (requiere token de CLIENTE) y comparar con el pedido creado
# POST /api/v1/orders/cotizar  { "items": [ { "productId": "<uuid>", "quantity": 1.5 } ] }
```

Comprobar que `totalCents` de la cotización es **igual** al `totalCents` del pedido creado con los mismos ítems y que el stock del
producto no cambió tras cotizar.

## 5 · Pruebas automáticas

```powershell
pnpm lint
pnpm --filter @mercado/shared build
pnpm --filter web typecheck
pnpm test                          # unitarias (estadoVisible, generador de código, formato)
pnpm --filter api test:e2e         # integración API (en segundo plano: es larga)
pnpm test:web:e2e                  # Playwright, incluye rediseno-cliente.spec.ts
pnpm test:web:e2e:pagos            # compra con Mercado Pago simulado
```

## 6 · Rendimiento y evidencias (Fase E)

1. `pnpm build` y `pnpm --filter web start`; Lighthouse móvil sobre `/` y `/catalogo` (3 corridas, mediana): rendimiento ≥ 85,
   accesibilidad ≥ 95.
2. `pnpm --filter web capturas:ui` (ajustado a 360, 768 y 1280 px) → `docs/evidencias/011/`: inicio, catálogo, carrito, ticket, mis pedidos.
3. Redactar `docs/evidencias/011.md` con resultados, y comprobar que **ninguna** prueba de las specs 001–010 se debilitó ni se saltó.

## 7 · Paso manual B7 y despliegue (cuando se fusione)

**Paso previo (antes de `supabase db push`)**: verificar en Supabase que los nombres de categorías no tengan caracteres
corruptos (por ejemplo `�` en «L�cteos»): `select id, name from categories where name ~ '[^[:print:]]' or name like '%' || chr(65533) || '%';`.
El slug de la migración se deriva del nombre, y un nombre corrupto produce un slug incorrecto (`l-cteos`). Corregir el nombre
(y su slug) antes de aplicar la migración.

`supabase db push` con la migración nueva; luego Render (API) y Vercel (web). Verificar en producción solo humo: `/`, `/catalogo`,
`/health/ready`.
**B7 (manual, no es código)**: en el panel de Mercado Pago Developers → tu aplicación, configurar el **nombre de la tienda/negocio** que
se muestra en "te llevaremos a …", y comprobar con un pago de Sandbox que el botón "Volver al sitio" lleva a
`https://ayacuchomarket.com/pedidos/<id>/resultado-pago`. En Render verificar `FRONT_URL_PAGO_RESULTADO=https://ayacuchomarket.com/pedidos` (la API añade `/<pedido>/resultado-pago`) y `APP_WEB_URL=https://ayacuchomarket.com` (sin ruta). **No se automatiza**: es un paso del panel de Mercado Pago, hecho por la persona responsable (decisión del usuario, 2026-12-06).
Con `localhost` MP rechaza `auto_return` y no hay redirección automática: es lo esperado en desarrollo.
