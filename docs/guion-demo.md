# Guion de la demo (8–10 minutos)

Recorrido de la sustentación sobre **https://www.ayacuchomarket.com** (API: https://api.ayacuchomarket.com). Mercado Pago
funciona en **sandbox**: no se mueve dinero real.

> **Credenciales:** este documento no lleva contraseñas. Ten a mano, antes de empezar, las cuentas de demostración
> (cliente, comerciante, repartidor, admin) y el comprador de prueba de Mercado Pago, guardadas en tu gestor de
> contraseñas. Las cuentas locales de `pnpm dev:seed-*` son solo para Docker y no existen en producción.

## Antes de empezar (10 minutos antes)

| Qué                                           | Cómo                                                                                                                                                     |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Despertar la API** (Render gratuito duerme) | Abre https://api.ayacuchomarket.com/health/ready hasta ver `200`. El primer arranque en frío puede tardar ~20 s.                                         |
| 4 sesiones listas                             | Cuatro ventanas/perfiles del navegador: cliente, comerciante, repartidor y admin, ya con sesión iniciada. Usa 360–412 px (modo móvil) en la del cliente. |
| Stock suficiente                              | Dos puestos con productos activos y stock (por ejemplo un puesto de Frutas y uno de Verduras/Abarrotes).                                                 |
| Comprador de prueba de Mercado Pago           | Usuario comprador de prueba y tarjeta de prueba del panel de desarrolladores de Mercado Pago (no la tuya).                                               |
| Pestañas de respaldo                          | GitHub Actions, la carpeta `docs/evidencias/` y las capturas de k6 abiertas (ver «Plan B»).                                                              |

## Línea de tiempo

| Min  | Paso                                      |
| ---- | ----------------------------------------- |
| 0:00 | 1. Presentación y problema                |
| 0:45 | 2. El cliente compra a dos puestos        |
| 2:45 | 3. Pago en Mercado Pago (sandbox)         |
| 4:00 | 4. El comerciante marca LISTO             |
| 4:45 | 5. El repartidor recoge y entrega con PIN |
| 6:15 | 6. Dashboard y resumen del admin          |
| 7:00 | 7. Asistente de compras con IA            |
| 7:45 | 8. Dominio, Actions, k6 y evidencias      |
| 9:30 | 9. Cierre                                 |

## 1. Presentación (0:00–0:45)

- «AyacuchoMarket: un marketplace para el mercado de abastos. El cliente compra a **varios puestos con un solo carrito** y
  paga **una sola vez**; un repartidor compra en los puestos y entrega.»
- Muestra la portada pública (`/`) sin iniciar sesión: tiendas y búsqueda. Menciona los cuatro roles.

## 2. El cliente compra a dos puestos (0:45–2:45)

1. Sesión de **cliente**. En `/buscar` busca un producto (por ejemplo «tomate») y abre su detalle.
2. Agrégalo al carrito; entra a la tienda de **otro puesto** y agrega otro producto (si es por kilo, nota el mínimo de
   250 g).
3. Abre `/carrito`: el carrito agrupa por puesto y muestra precio y disponibilidad vigentes.
4. Escribe la dirección de entrega y confirma el pedido.

**Qué decir:** el carrito vive en el navegador; al confirmar, el servidor recalcula los precios y descuenta el stock de
forma **atómica** (todo o nada, sin sobreventa). Se crea un pedido con **un subpedido por puesto**, en `PENDIENTE_PAGO`,
con 30 minutos para pagar.

## 3. Pago en Mercado Pago sandbox (2:45–4:00)

1. En «Mis pedidos» pulsa **Pagar con Mercado Pago**: se abre el Checkout Pro (sandbox) con el total = productos + envío.
2. Paga con el comprador y la tarjeta de prueba.
3. Al volver a `/pedidos/<id>/resultado-pago` el pedido figura **Pagado**.

**Qué decir:** una sola preferencia por pedido; la confirmación llega por **webhook firmado** e idempotente y la API
consulta el pago al proveedor antes de marcar `PAGADO`. En este momento se genera el **PIN de 4 dígitos** que verá el
cliente en el detalle del pedido: anótalo para el paso 5.

## 4. El comerciante marca LISTO (4:00–4:45)

1. Sesión de **comerciante** → `/mi-puesto/pedidos`: aparece el subpedido de su puesto (solo se ven pedidos pagados).
2. Pulsa **Listo** (puede ir directo desde `PENDIENTE`).
3. Si hay un segundo comerciante, repite desde su sesión.

**Qué decir:** el comerciante solo ve lo suyo; un pedido de otro puesto responde 404 (RB-01). Si rechazara el subpedido,
el stock vuelve y se solicita un reembolso automático.

## 5. El repartidor recoge y entrega (4:45–6:15)

1. Sesión de **repartidor** → `/entregas/disponibles`: el pedido pagado aparece; pulsa **Tomar**.
2. En `/entregas` verás por puesto el código, el sector y qué comprar. Marca **Recogido** en cada puesto (en la vida real
   paga ahí con Yape/Plin o efectivo): el subpedido pasa a `RECOGIDO` y se registra la liquidación.
3. Pulsa **Entregar** e ingresa el **PIN** del cliente: el pedido pasa a `ENTREGADO`.
4. Vuelve a la sesión del cliente: «Mis pedidos» muestra **Entregado**.

**Qué decir:** «tomar» es atómico (solo un repartidor se queda el pedido, máximo 3 activos); la entrega exige el PIN y que
todos los subpedidos estén recogidos.

## 6. Dashboard y resumen del admin (6:15–7:00)

1. Sesión de **admin** → `/admin`: ventas por día, pedidos por estado, top de productos y puestos.
2. `/admin/resumen`: **cobrado, reembolsado, pagado a puestos** y ganancia del repartidor (S/ de envío del pedido recién
   entregado). Aquí se ve la **liquidación** del paso 5.
3. Menciona `/admin/reembolsos` (reintento de reembolsos fallidos) y `/admin/pedidos`.

## 7. Asistente de compras con IA (7:00–7:45)

1. Sesión de **cliente**: abre el asistente y escribe algo como «quiero preparar un caldo para cuatro personas».
2. Muestra los productos sugeridos y agrégalos al carrito.

**Qué decir:** el modelo es Gemini; la API **descarta ids inventados y productos sin stock** y limita a 10 peticiones por
minuto por usuario. Si no hay clave configurada, el botón se oculta.

## 8. Dominio, Actions, k6 y evidencias (7:45–9:30)

| Qué mostrar                  | Dónde                                                                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Dominio y HTTPS              | `www.ayacuchomarket.com`, candado del navegador; `ayacuchomarket.com` redirige (308) a `www`. Detalle: `docs/dominio-dns-cdn.md`        |
| CI/CD                        | Pestaña **Actions** del repositorio: último run de `main` en verde (Lint/build/test, Integración, Desplegar API, Smoke). `docs/cicd.md` |
| Pruebas                      | Resumen de Vitest del job: 460 pruebas unitarias de la API, 58 de `shared`, 863 de integración (CI #77)                                 |
| k6 (carga)                   | `docs/evidencias/carga/` y `capturas/`: smoke, flujo de 20 VUs, catálogo 100 VUs con y sin caché, comparación                           |
| Evidencias de pago y entrega | `docs/evidencias/008-produccion/` y `docs/evidencias/009-produccion/`                                                                   |
| Capturas de interfaz         | `docs/evidencias/ui-v2/` (móvil 375 px y escritorio, por rol)                                                                           |

**Qué decir sobre k6 (sé honesto con los números):** última corrida con 100 usuarios virtuales y **0 % de errores**: el
catálogo con caché dio mediana 16,8 ms, p(95) 127,5 ms y 208 req/s; sin caché, mediana 32,7 ms, p(95) 111,5 ms y 201 req/s.
La caché reduce la mediana a la mitad y sirvió el 75 % de las peticiones desde Redis (`X-Cache: HIT`); en el p(95) no
hay ventaja en esta máquina. Una corrida intermedia con caché cruzó el umbral de 500 ms (p(95) 542 ms) y no se
diagnosticó por qué; si te lo preguntan, di que las colas de latencia varían entre corridas en el equipo local y que por
eso se conservan todas las tandas en `docs/evidencias/carga/`.

## 9. Cierre (9:30–10:00)

- Recapitula: SDD con specs, monolito modular, concurrencia resuelta en PostgreSQL, pago con Mercado Pago, CI/CD con
  despliegue automático, pruebas unitarias, de integración, e2e y de carga.
- Limitaciones y trabajo futuro: `docs/RESUMEN-PARA-INFORME.md`.

## Plan B

| Si pasa esto                                                        | Haz esto                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Render dormido** (la web carga pero las acciones tardan o fallan) | Abre `https://api.ayacuchomarket.com/health/ready` y espera ~20–30 s hasta `200`; mientras tanto, explica la arquitectura (`docs/arquitectura.md`). Recuerda que es plan gratuito. Si no despierta, pasa a las capturas.                                                                                            |
| **Mercado Pago lento o sandbox caído**                              | Muestra `docs/evidencias/008-produccion/` (pago acreditado, comprobante, resultado) y `docs/evidencias/009-produccion/` (flujo completo). Si el pedido ya existe sin pagar, usa la opción de verificar el pago del pedido o continúa con un pedido pagado de antes.                                                 |
| **Sin internet**                                                    | Usa las capturas de `docs/evidencias/ui-v2/`, `005-capturas/` y `009-produccion/`, las de `docs/evidencias/carga/capturas/` y el video de respaldo del flujo completo (grábalo antes: cliente → pago → LISTO → entrega). Entorno local posible con Docker: `pnpm dev:infra:up`, `pnpm dev`, `pnpm dev:seed-orders`. |
| **Se acabó el stock de la demo**                                    | Entra como comerciante a «Mis productos» y ajusta el stock desde `/mi-puesto/<id>/productos/<id>`, o crea otro producto.                                                                                                                                                                                            |
| **El asistente de IA no responde**                                  | Es opcional: sin clave o con la cuota agotada responde 503 y el botón se oculta. Continúa con la búsqueda normal.                                                                                                                                                                                                   |
| **Se olvidó el PIN**                                                | Está en el detalle del pedido del cliente (`/pedidos/<id>`). Si se bloquea por intentos, el admin lo desbloquea con «Desbloquear entrega» (en `/admin/resumen`).                                                                                                                                                    |

**Recomendación:** graba un video de 3–4 minutos del flujo completo la víspera, con las mismas cuentas, y déjalo en el
escritorio como último recurso.
