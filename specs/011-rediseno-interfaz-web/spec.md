# Especificación de funcionalidad: Rediseño de la interfaz web y mejoras de apoyo

**Rama**: `011-rediseno-interfaz-web`

**Creada**: 2026-12-04

**Estado**: Aprobada (modo rápido: sin clarify, por decisión del usuario)

**Entrada**: "Spec 010: Rediseño de la interfaz web (cliente primero, luego vendedor/repartidor/admin) con sistema de
diseño propio, más mejoras pequeñas de backend que la UI necesita."

**Referencias**: constitución v1.1.0 (principios II, IV, V, VII, VIII, XI, XII), ficha maestra (RB-01…RB-12), specs
005+006 (pedidos, subpedidos, stock), 008 (pago Mercado Pago), 009 (repartidor, PIN).

> **Numeración**: el usuario la pidió como "Spec 010", pero `specs/010-dashboard-ia` ya existe (dashboard del admin e
> IA). Esta funcionalidad usa el número **011**. Las rutas de evidencias van en `docs/evidencias/011/`.

## Clarificaciones

### Decisiones del usuario (2026-12-04, mensaje de la spec)

1. Modo rápido: no se ejecuta clarify; lo menor va a "Supuestos".
2. **No cambian** reglas de negocio de pedidos, pagos, reembolsos ni repartidor (specs 005–009): solo presentación y los
   endpoints/campos listados aquí.
3. Sistema de diseño propio (no copiar a terceros), solo modo claro, tipografía Manrope.
4. Orden de entrega: primero el cliente (P1/P2), después vendedor, repartidor y admin (P3).
5. Fuera de alcance: ofertas/descuentos, modo oscuro, reseñas, página nueva de detalle de producto, app móvil, cambios en
   reglas de pago/reembolso/repartidor, notificaciones push, IA/LLM.

### Textos y valores definidos por el usuario (2026-12-04)

- **Colores, radios, sombras y tipografía (D1)**: tabla completa en `research.md` D-10; es la fuente de FR-001.
- **Hero**: título "Todo el mercado en un solo carrito"; subtítulo "Compra en varios puestos y recibe tu pedido en un solo viaje".
- **Buscador del hero**: placeholder "Busca papa, palta, queso, quinua…"; botón "Buscar".
- **Beneficios (3)**: "Varios puestos, un solo pedido" · "Pago seguro con Mercado Pago" · "Delivery a tu puerta".
- **¿Cómo funciona? (3 pasos)**:
  1. "Elige en varios puestos" — "Agrega productos de distintos puestos del mercado a un mismo carrito."
  2. "Paga una sola vez" — "Pagas todo junto, con el envío incluido, de forma segura con Mercado Pago."
  3. "Recibe con tu PIN" — "El repartidor recoge en cada puesto y te entrega. Dale tu PIN solo al recibir."

## Escenarios de usuario y pruebas _(obligatorio)_

### Historia 1 — Navegar con una cabecera única y encontrar productos (Prioridad: P1)

Una persona entra a AyacuchoMarket y ve una sola barra fija con el logo, las secciones (Inicio, Catálogo, Carrito con
contador, Mis pedidos) y su cuenta. En Inicio ve un hero con imágenes, un buscador grande, categorías con imagen y los
productos recién llegados. Desde el buscador o una categoría llega al Catálogo, donde filtra, ordena y ve cuántos
productos hay.

**Por qué P1**: es la puerta de entrada; hoy la cabecera ocupa demasiado alto y el catálogo no permite ordenar ni
contar. Sin esto el resto del rediseño no se percibe.

**Prueba independiente**: como invitado, desde Inicio llegar a un producto por categoría o por búsqueda y agregarlo al
carrito en menos de 3 clics, sin iniciar sesión hasta el momento de pagar.

**Escenarios de aceptación**:

1. **Dado** cualquier página, **cuando** se hace scroll, **entonces** la cabecera sigue visible y es una única barra
   (sin banner ni segunda fila); la sección activa aparece resaltada.
2. **Dado** un invitado, **cuando** mira la cabecera, **entonces** ve "Ingresar" y "Crear cuenta"; un usuario con sesión
   ve su menú de cuenta (Mi perfil, Salir).
3. **Dado** una pantalla de 360 px, **cuando** se abre la cabecera, **entonces** muestra logo, carrito con contador y
   menú hamburguesa que abre un panel con las secciones.
4. **Dado** la ruta antigua `/tiendas`, **cuando** se visita, **entonces** redirige a `/catalogo`.
5. **Dado** Inicio, **cuando** carga, **entonces** el hero muestra un carrusel de 3 imágenes (avanza solo cada 6 s, con
   flechas, puntos y pausa; no se mueve solo si el usuario prefiere movimiento reducido; operable con teclado), el título
   y subtítulo definidos, el buscador y 3 beneficios.
6. **Dado** el buscador de Inicio, **cuando** se escribe "tomate" y se envía, **entonces** se abre
   `/catalogo?q=tomate`.
7. **Dado** `/catalogo`, **cuando** se elige una categoría, un orden (Más recientes, Precio menor, Precio mayor, Nombre
   A–Z) o se busca, **entonces** la URL refleja el filtro (compartible/recargable) y se muestra "N productos" con el
   total real, no solo los cargados.
8. **Dado** más productos que los de una página, **cuando** se pulsa "Cargar más", **entonces** se agregan sin repetir
   ni saltar productos aunque haya precios iguales.
9. **Dado** una búsqueda "platano" o "PLÁTANO", **cuando** se busca, **entonces** encuentra "Plátano" (insensible a
   mayúsculas y tildes).
10. **Dado** una tarjeta de producto, **cuando** se agrega, **entonces** el botón pasa a un selector de cantidad; un
    producto sin stock muestra "Agotado" deshabilitado.
11. **Dado** una categoría o producto sin imagen, **cuando** se muestra, **entonces** aparece un reemplazo (color + icono)
    y la página no se rompe.

---

### Historia 2 — Carrito claro con envío visible y pago (Prioridad: P2)

El cliente revisa su carrito agrupado por puesto, ve productos, puestos, subtotal, **envío y total antes de pagar**, pasa
al paso de entrega (dirección, referencia, teléfono si existe) y paga con Mercado Pago por el mismo monto que vio.

**Por qué P2**: el envío hoy no se ve hasta confirmar y los textos técnicos generan desconfianza.

**Prueba independiente**: con 2 puestos en el carrito, el resumen muestra subtotal + S/ 5.00 de envío = total, y ese total
es exactamente el del pedido creado.

**Escenarios de aceptación**:

1. **Dado** un carrito con productos de 2 puestos, **cuando** se abre, **entonces** hay una tarjeta por puesto (nombre
   comercial o "Puesto <código>", sin repetir el código), con ítems (imagen, nombre, precio unitario, cantidad, quitar) y
   subtotal del puesto, y un resumen con productos, puestos, subtotal, envío y total.
2. **Dado** el resumen, **cuando** cambia una cantidad o se quita un ítem, **entonces** los totales se actualizan con la
   cotización del servidor y el botón "Continuar" se bloquea mientras se recalcula.
3. **Dado** "Vaciar carrito", **cuando** se pulsa, **entonces** pide confirmación antes de vaciar.
4. **Dado** el paso Entrega, **cuando** se completa dirección y referencia, **entonces** el botón dice "Pagar con Mercado
   Pago · S/ X" con el mismo X de la cotización.
5. **Dado** un carrito vacío, **cuando** se abre, **entonces** muestra un estado vacío con enlace al catálogo.
6. **Dado** cualquier texto de esta pantalla, **cuando** se lee, **entonces** no contiene jerga técnica (p. ej. "lo calcula
   el servidor").
7. **Dado** que un producto se agotó o cambió de precio tras cotizar, **cuando** se continúa, **entonces** se informa con
   un mensaje claro y las reglas de stock/precio vigentes (spec 005/006) siguen mandando.

---

### Historia 3 — Ticket de confirmación y detalle del pedido (Prioridad: P2)

Tras pagar, el cliente vuelve de Mercado Pago a una pantalla que confirma el pago ("Confirmando tu pago…"), y al
aprobarse muestra un **ticket** con el código del pedido, estado, fecha, dirección, envío, total y el PIN de entrega
(ocultable). A la derecha ve, por puesto, el progreso Pagado → Preparando → Listo → Recogido → Entregado con la hora de
cada paso.

**Por qué P2**: es el momento de mayor ansiedad del cliente; hoy no hay prueba visual del pedido ni progreso por puesto.

**Prueba independiente**: pagar con Mercado Pago simulado y ver el ticket con "AYM-XXXXXX" y el PIN en menos de 1 minuto.

**Escenarios de aceptación**:

1. **Dado** el regreso desde Mercado Pago con el id del pedido, **cuando** el pago aún se verifica, **entonces** se
   muestra "Confirmando tu pago…" y la pantalla se actualiza sola al resolverse (comportamiento de verificación existente).
2. **Dado** un pago aprobado, **cuando** se muestra el resultado, **entonces** aparece el ticket con código "AYM-" +
   6 caracteres, badge "Pago aprobado", fecha, dirección de entrega, envío y total; el PIN de entrega se ve siempre
   (sin botón), grande, con el texto "Dale este PIN al repartidor" (corrección fix/011-pin-entrega; spec 009, FR-009).
3. **Dado** que Mercado Pago está en modo de prueba, **cuando** se muestra el ticket, **entonces** incluye el badge "Modo de
   prueba · sin dinero real".
4. **Dado** un pago rechazado, **cuando** se muestra el resultado, **entonces** hay un mensaje claro y "Reintentar pago";
   si está pendiente, un mensaje para volver más tarde.
5. **Dado** cada subpedido, **cuando** se muestra, **entonces** el stepper marca el paso actual y la hora de cada paso ya
   cumplido (aceptado, listo, recogido, entregado); un subpedido cancelado o rechazado se muestra con su estado propio.
6. **Dado** un subpedido que la regla actual permite cancelar, **cuando** se muestra, **entonces** "Cancelar este puesto"
   es un botón pequeño secundario de peligro que abre una confirmación; si la regla no lo permite, no aparece.
7. **Dado** "Guardar ticket", **cuando** se pulsa, **entonces** se imprime/guarda solo el ticket (sin cabecera ni resto de
   la página).
8. **Dado** la pantalla de resultado, **cuando** se abre con un pedido ajeno o inexistente, **entonces** responde como
   hoy (404 idéntico, RB-01).

---

### Historia 4 — Mis pedidos con una sola etiqueta de estado (Prioridad: P2)

El cliente ve sus pedidos separados en "En curso" y "Anteriores", cada uno en una fila compacta con código, fecha, número
de puestos, **una sola etiqueta** de estado, total y acceso al detalle. Los pedidos por pagar muestran cuánto falta para
que venzan y el botón "Pagar" en la misma fila.

**Por qué P2**: hoy hay tarjetas grandes sin código y dos etiquetas simultáneas que confunden.

**Prueba independiente**: un pedido recién pagado aparece en "En curso" con su código y exactamente una etiqueta
("Pagado · en preparación").

**Escenarios de aceptación**:

1. **Dado** pedidos en distintos estados, **cuando** se abre Mis pedidos, **entonces** los no terminales van en "En curso" y
   los terminales (entregado, cancelado, vencido, reembolsado) en "Anteriores".
2. **Dado** cualquier combinación de estado de pedido/subpedido y estado de pago, **cuando** se muestra, **entonces** se ve
   una única etiqueta con su color, definida por un solo mapeo compartido (ver FR-006).
3. **Dado** un pedido con pago pendiente, **cuando** se muestra, **entonces** la fila trae la cuenta regresiva de
   vencimiento y el botón "Pagar".
4. **Dado** que no hay pedidos, **cuando** se abre, **entonces** hay un estado vacío con enlace al catálogo.

---

### Historia 5 — Vendedor, repartidor y admin con el mismo sistema visual (Prioridad: P3)

Las pantallas de vendedor, repartidor y admin adoptan cabecera, colores, tablas, etiquetas, botones, tarjetas y stepper
nuevos, sin cambiar sus flujos. El repartidor tiene botones grandes pensados para el celular. El vendedor edita el
"Nombre comercial del puesto"; el admin gestiona imagen y orden de las categorías y busca pedidos por código.

**Por qué P3**: es consistencia y operación; el cliente es la prioridad.

**Prueba independiente**: un vendedor cambia su nombre comercial y el cliente lo ve en el catálogo y carrito; el admin busca
"AYM-…" y encuentra el pedido.

**Escenarios de aceptación**:

1. **Dado** un vendedor, **cuando** guarda en Mi puesto el "Nombre comercial del puesto" (2 a 60 caracteres, el mismo nombre de su
   tienda), **entonces** las pantallas del cliente muestran ese nombre; si coincide con el código, muestran "Puesto <código>".
2. **Dado** un vendedor, **cuando** intenta cambiar el nombre de un puesto ajeno, **entonces** no es posible
   (respuesta idéntica a un recurso inexistente).
3. **Dado** el admin, **cuando** edita imagen u orden de una categoría, **entonces** el catálogo público lo refleja al
   instante (sin esperar a que caduque la caché) y queda registrado en auditoría.
4. **Dado** el admin, **cuando** busca un pedido por su código, **entonces** lo encuentra.
5. **Dado** el repartidor en un celular de 360 px, **cuando** opera sus entregas, **entonces** los botones de acción son
   grandes y alcanzables con el pulgar; los flujos (tomar, recoger, entregar con PIN) no cambian.
6. **Dado** cualquier rol, **cuando** ve un pedido o subpedido, **entonces** la etiqueta de estado es la misma que vería el
   cliente para esa combinación.

---

### Casos límite

- Pedidos anteriores a esta spec: reciben código al migrar (único, sin ambiguos) y tiempos de transición reconstruidos
  desde la auditoría cuando existan; si no hay dato, el paso se muestra sin hora.
- Colisión de códigos al crear un pedido: se reintenta con otro código; el cliente nunca ve un error por esto.
- Categorías duplicadas o con mayúsculas inconsistentes ("verduras"): se normalizan y no quedan duplicados.
- Catálogo: parámetro de orden/límite o continuación inválidos → 400 claro; límite máximo 50 por carga (valor actual, conservado); búsqueda vacía = sin filtro.
- Cotizar con un producto agotado, inexistente o de otro estado: responde con el error ya conocido de la creación de pedidos.
- Redis caído: el catálogo sigue correcto (más lento); la caché nunca es fuente de verdad.
- Mercado Pago devuelve al usuario a una ruta sin id de pedido: se muestra Mis pedidos, no una página vacía.
- Imagen de categoría/producto/hero que falla al cargar: reemplazo visual, sin romper el diseño.
- Usuario con `prefers-reduced-motion`: sin autoplay ni animaciones de desplazamiento.
- Pantallas de 360 a 412 px: sin desbordes horizontales en ninguna de las pantallas listadas.

## Requisitos _(obligatorio)_

### Requisitos funcionales

**Sistema de diseño**

- **FR-001**: La web MUST usar un conjunto único de colores, radios (10/16/24 px), sombras suaves y tipografía Manrope,
  solo en modo claro, con los valores de color definidos en la decisión D1 del usuario (`research.md` D-10); los precios usan cifras de ancho
  fijo y la moneda se muestra "S/ 9.50".
- **FR-002**: Las fechas MUST mostrarse en es-PE con el formato "4 dic. 2026, 5:12 p. m.".
- **FR-003**: MUST existir un conjunto de componentes reutilizables por todos los roles: botón (primario, secundario,
  fantasma, peligro), etiqueta de estado, tarjeta, stepper, estado vacío, esqueleto de carga, precio, selector de
  cantidad, modal de confirmación y ticket.
- **FR-004**: Toda pantalla listada MUST tener estados de carga (esqueleto), vacío y error, y ser usable desde 360 px.
- **FR-005**: Texto sobre fondo MUST cumplir contraste AA, todo control MUST tener foco visible, los iconos sin texto
  MUST tener nombre accesible y las imágenes texto alternativo.
- **FR-006**: MUST existir **una sola** función que convierte (estado del pedido o subpedido + estado de pago) en una única
  etiqueta y color, usada por cliente, vendedor, repartidor y admin. Cubre todas las combinaciones válidas; ejemplos:
  PENDIENTE_PAGO → "Falta pagar" (aviso); PAGADO + PENDIENTE → "Pagado · en preparación"; EN_CAMINO → "En camino";
  ENTREGADO → "Entregado" (éxito); EXPIRADO → "Venció sin pagar" (gris); REEMBOLSADO → "Reembolsado". Ninguna pantalla
  muestra dos etiquetas de estado a la vez para el mismo pedido.

**Cabecera, pie y rutas**

- **FR-007**: MUST haber una sola barra de navegación fija (fondo blanco con desenfoque y borde inferior) con logo, Inicio,
  Catálogo, Carrito (icono + contador), Mis pedidos y cuenta (menú o Ingresar/Crear cuenta); en móvil, logo + carrito +
  menú hamburguesa con panel. Se elimina el banner de ilustración.
- **FR-008**: MUST haber un pie de página simple con logo, enlaces, "Hecho en Ayacucho" y créditos de fotos.
- **FR-009**: Las rutas antiguas MUST redirigir a su equivalente (`/tiendas` → `/catalogo`).

**Inicio y catálogo**

- **FR-010**: Inicio MUST mostrar hero con carrusel de 3 imágenes (autoplay 6 s, flechas, puntos, pausa, teclado,
  movimiento reducido respetado), degradado que asegure contraste del texto, buscador y 3 beneficios; luego categorías en
  círculos con imagen (con "Ver todo"), "Recién llegados" (8 productos) y "¿Cómo funciona?" en 3 pasos.
- **FR-011**: `/catalogo` MUST mostrar franja con título y buscador, categorías laterales (chips horizontales en móvil),
  título de categoría, "N productos", selector "Ordenar por", grilla de 4/3/2 columnas, tarjetas con imagen cuadrada,
  categoría, nombre, puesto, precio con unidad, y acción Agregar / selector de cantidad / Agotado.
- **FR-012**: Categoría, búsqueda y orden MUST sincronizarse con la URL; "Cargar más" MUST paginar.
- **FR-013**: Una tarjeta MUST mostrar el puesto como nombre comercial, o "Puesto <código>" si no lo tiene.

**Carrito, entrega, resultado y pedidos**

- **FR-014**: El carrito MUST agrupar por puesto, mostrar ruta de navegación e indicador de pasos (Carrito · Entrega · Pago),
  resumen fijo con productos, puestos, subtotal, envío y total, "Vaciar carrito" con confirmación y textos sin jerga.
- **FR-015**: El paso Entrega MUST pedir dirección y referencia (y mostrar el teléfono si existe) y ofrecer "Pagar con
  Mercado Pago · S/ X" con el total cotizado.
- **FR-016**: La pantalla de resultado MUST cubrir los estados verificando, aprobado (ticket), rechazado (reintentar) y
  pendiente, con ticket imprimible por separado, PIN ocultable y badge de modo de prueba cuando aplique.
- **FR-017**: El detalle MUST mostrar por subpedido el progreso con hora de cada paso, ítems y subtotal, y la acción
  "Cancelar este puesto" solo cuando la regla vigente la permite, con confirmación.
- **FR-018**: Mis pedidos MUST separar "En curso" y "Anteriores", con filas compactas (código, fecha, n.º de puestos, una
  etiqueta, total) y, para pagos pendientes, cuenta regresiva y botón "Pagar".

**Otros roles**

- **FR-019**: Vendedor, repartidor y admin MUST adoptar el mismo sistema visual sin cambiar sus flujos; el repartidor con
  botones grandes.
- **FR-020**: El vendedor MUST poder editar el nombre comercial de su puesto; el admin, imagen y orden de categorías y
  buscar pedidos por código.

**Datos y API de apoyo**

- **FR-021 (código de pedido)**: Cada pedido MUST tener un código único legible "AYM-" + 6 caracteres de un alfabeto sin
  caracteres ambiguos (0/O/1/I/L), generado al crearlo (reintentando si choca), asignado también a los pedidos existentes,
  devuelto en toda respuesta de pedido y buscable por el admin.
- **FR-022 (categorías)**: Cada categoría MUST tener identificador legible único (slug), imagen opcional y orden;
  los nombres se normalizan (mayúscula inicial, sin duplicados); el listado sale ordenado por orden; el admin edita imagen
  y orden, y el cambio se ve de inmediato en el catálogo público.
- **FR-023 (puesto)**: El nombre comercial del puesto es el nombre de su tienda (2–60 caracteres), que ya edita solo su vendedor;
  las respuestas de producto, carrito y pedido incluyen del puesto: código, nombre y sector. Si el nombre falta o es igual al
  código, la interfaz muestra "Puesto <código>".
- **FR-024 (catálogo)**: El listado público de productos MUST aceptar categoría (slug), texto, orden (recientes, precio
  ascendente, precio descendente, nombre) y límite (máx. 50), seguir paginando por continuación ("cargar más") y devolver los
  ítems, el total y cómo pedir más; sin `orden` se comporta como hasta ahora; la búsqueda ignora mayúsculas y tildes; el orden
  es estable; un parámetro inválido responde 400.
- **FR-025 (cotización)**: MUST existir una operación para clientes autenticados (con límite de uso por usuario) que, dados
  los ítems del carrito, devuelve subtotales por puesto, envío y total **calculados con la misma regla que la creación del
  pedido**, sin reservar stock. El subtotal cotizado MUST ser igual al total de los puestos del pedido creado con los mismos ítems, y el total cotizado (subtotal + envío) MUST ser igual al total del pedido con pago habilitado y al monto que se envía a la preferencia de Mercado Pago.
- **FR-026 (tiempos)**: El detalle del subpedido MUST exponer la fecha y hora de cada transición (aceptado, listo,
  recogido, entregado); para subpedidos antiguos se reconstruyen desde la auditoría cuando sea posible.
- **FR-027 (retorno de pago)**: El regreso desde Mercado Pago (éxito, fallo, pendiente y regreso automático) MUST llevar a
  la pantalla de resultado con el id del pedido, y la preferencia de pago MUST mostrar el nombre de la tienda en lugar de
  un mensaje vacío. La lógica de pagos no cambia.
- **FR-028 (auditoría y seguridad)**: Las ediciones de imagen/orden de categoría MUST quedar auditadas, y el código del pedido
  consta en la auditoría de su creación; el nombre del puesto sigue auditándose como hoy (edición de tienda); un recurso ajeno responde 404 idéntico al
  inexistente (RB-01).

**Imágenes**

- **FR-029**: Las imágenes de terceros MUST tener licencia libre y sus créditos en `docs/creditos-imagenes.md`; si falta
  una imagen se usa un reemplazo (color + icono) sin romper la página; solo la primera imagen del hero se carga con
  prioridad, el resto de forma diferida.

### Entidades clave

- **Pedido**: ahora con código legible único; mantiene sus subpedidos, estado derivado y estado de pago.
- **Subpedido**: ahora expone hora de aceptación, listo, recogido y entrega.
- **Categoría**: nombre normalizado, slug, imagen opcional, orden.
- **Puesto**: código, nombre comercial (el de su tienda), sector.
- **Cotización**: subtotales por puesto, envío y total; no persiste ni reserva stock.
- **Etiqueta de estado visible**: texto + color derivados de estado y estado de pago.

## Criterios de éxito _(obligatorio)_

### Resultados medibles

- **SC-001**: Un usuario nuevo, desde Inicio, encuentra un producto por categoría o búsqueda y lo agrega al carrito en
  menos de 3 clics.
- **SC-002**: El total con envío se ve antes de pagar y coincide al céntimo con lo cobrado, en el 100 % de las pruebas.
- **SC-003**: Tras pagar, el cliente ve su ticket con código de pedido y PIN en menos de 1 minuto.
- **SC-004**: Cada pedido muestra una sola etiqueta de estado, idéntica en cliente, vendedor, repartidor y admin, en el 100 %
  de las combinaciones de estado válidas.
- **SC-005**: En móvil, Inicio y Catálogo alcanzan puntaje de rendimiento ≥ 85 y de accesibilidad ≥ 95 (Lighthouse).
- **SC-006**: Ninguna de las pantallas listadas presenta desbordes horizontales ni controles inalcanzables entre 360 y
  1280 px (capturas de evidencia en 360, 768 y 1280 px).
- **SC-007**: Las pruebas existentes de las specs 001–010 siguen en verde y el CI pasa; no hay regresiones en los flujos
  005–009.
- **SC-008**: Buscar con o sin tildes y en mayúsculas o minúsculas devuelve los mismos productos.

## Supuestos

- Las imágenes del hero y de categorías las aporta el usuario en `apps/web/public/images/{hero,categorias}` (de licencia libre,
  con créditos en `docs/creditos-imagenes.md`). Cualquier imagen que falte usa el reemplazo visual (color + icono).
- El envío fijo de S/ 5.00 y todas las reglas de pedido, pago, reembolso y reparto permanecen como en las specs 005–009;
  esta spec solo las muestra.
- "Cancelar este puesto" conserva exactamente la condición actual de la spec 005/008; la UI solo la refleja.
- La etiqueta "En curso" agrupa todo pedido que no sea terminal; "Anteriores", los terminales (entregado, cancelado,
  venció sin pagar, reembolsado).
- El modo de prueba de Mercado Pago se determina con la configuración existente del servidor, expuesta al detalle del
  pedido; la UI no lo infiere.
- El catálogo ya existente (spec 003) es el origen de productos; "Recién llegados" son los 8 más recientes con stock.
- El texto de la franja y los beneficios usa el español del Perú; no hay internacionalización.
- Se entrega por fases (primero cliente P1/P2, luego P3); cada fase se revisa con el usuario antes de seguir (CLAUDE.md).
- Los cambios de esquema (código, categorías, puesto, tiempos) se hacen con migraciones versionadas; la caché de catálogo
  se invalida al editar categorías.
- La búsqueda por código de pedido del admin es por coincidencia exacta o parcial del código.
- El dashboard/IA de la spec 010 existente (`specs/010-dashboard-ia`) no se modifica, salvo adoptar los estilos nuevos en
  `/admin` como parte de P3.
