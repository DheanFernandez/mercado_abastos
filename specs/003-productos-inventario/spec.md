# Especificación de funcionalidad: Productos, categorías, imágenes e inventario básico

**Rama**: `003-productos-inventario`

**Creada**: 2026-11-14

**Estado**: Borrador (pendiente de aprobación)

**Entrada**: descripción del usuario: "Spec 003 productos-inventario (fusión de 003 y 004, MODO RÁPIDO: sin
ronda de clarify, decisiones ya tomadas). Categorías globales del admin; productos por puesto con modo de venta
por unidad o por kilo, presentación, precio en céntimos y estado; stock con ajuste manual auditado; imágenes con
subida por URL firmada y compresión en el cliente; imagen de la tienda con el mismo flujo; RB-01 en cada
endpoint; pantallas móviles de 360 a 412 px."

**Referencias**: ficha maestra (módulo 5, RB-01, RB-02, RB-03 y RB-12), spec 001 (roles, auditoría, errores
uniformes), spec 002 (puestos, tienda, RB-01 y `AccesoPuestos`), constitución (principios II, III, IV, VII,
VIII, IX, XI y XII).

## Clarifications

### Decisiones tomadas por el usuario (2026-11-14, modo rápido; no hay ronda de clarify)

- Las categorías son **globales** y solo las gestiona el admin; el comerciante únicamente las elige.
- Los productos **no se borran**: solo se desactivan y se reactivan.
- El stock vive en el propio producto; el comerciante lo ajusta a mano con un motivo. El descuento atómico
  sin sobreventa (RB-02, RB-03) **no entra**: es de las specs 005 y 006.
- Las imágenes van a un almacenamiento de archivos con lectura pública (productos y tiendas). El navegador
  sube el archivo directamente con un permiso de subida de un solo uso emitido por la API y luego confirma; la
  API comprueba propiedad y existencia antes de registrarla.
- Se acepta JPG, PNG y WebP de hasta 2 MB, máximo 3 imágenes por producto, una principal; el cliente
  comprime a WebP de 1280 px antes de subir.
- Solo se gestionan productos de puestos ACTIVOS con comerciante ACTIVO.
- La validación del cuerpo (400) va antes que la comprobación de propiedad (403), como en la spec 002.

## Escenarios de usuario y pruebas _(obligatorio)_

### Historia 1 - El admin mantiene las categorías del mercado (Prioridad: P1)

El admin crea las categorías globales (por ejemplo "Frutas", "Verduras", "Tubérculos", "Abarrotes"), las
renombra y las activa o desactiva. Los comerciantes las ven como lista de opciones al crear productos.

**Por qué esta prioridad**: sin categorías no se puede crear ningún producto.

**Prueba independiente**: con una cuenta admin, crear "Frutas" y "Verduras", renombrar una, desactivar otra y
comprobar que un comerciante solo puede elegir las activas.

**Escenarios de aceptación**:

1. **Dado** un admin, **cuando** crea la categoría "Frutas", **entonces** queda registrada y activa, y aparece
   en el listado que ve cualquier comerciante.
2. **Dado** la categoría "Frutas", **cuando** el admin crea "frutas " (otras mayúsculas o espacios extremos),
   **entonces** se rechaza indicando que el nombre ya está en uso.
3. **Dado** una categoría con productos, **cuando** el admin la desactiva, **entonces** deja de ofrecerse al
   crear o cambiar productos, pero los productos que ya la usan conservan su categoría y siguen visibles.
4. **Dado** un comerciante, cliente o repartidor, **cuando** intenta crear, renombrar o desactivar una
   categoría, **entonces** recibe 403 y no cambia nada.

---

### Historia 2 - El comerciante registra y mantiene los productos de su puesto (Prioridad: P1)

Desde el celular, el comerciante ve la lista de productos de su puesto, crea un producto (nombre, descripción,
categoría, modo de venta por unidad o por kilo, presentación como "atado" o "bolsa 1 kg", precio y stock
inicial), lo edita y lo desactiva o reactiva. No puede borrarlo.

**Por qué esta prioridad**: es el catálogo que el cliente comprará en las specs siguientes.

**Prueba independiente**: con un comerciante asociado a un puesto activo, crear "Plátano de seda" por kilo a
S/ 3,50, editar su precio, desactivarlo y reactivarlo.

**Escenarios de aceptación**:

1. **Dado** un comerciante con un puesto activo, **cuando** crea un producto válido, **entonces** queda
   registrado como ACTIVO en ese puesto con el stock inicial indicado y se audita.
2. **Dado** un producto, **cuando** el comerciante cambia nombre, descripción, categoría, presentación o
   precio, **entonces** el cambio se guarda y se audita con el precio anterior y el nuevo si cambió.
3. **Dado** un producto ACTIVO, **cuando** el comerciante lo desactiva, **entonces** pasa a INACTIVO, conserva
   todos sus datos, imágenes y stock, y puede reactivarse después; ambas acciones se auditan.
4. **Dado** un producto, **cuando** el comerciante busca cómo borrarlo, **entonces** no existe esa operación:
   solo desactivar.
5. **Dado** un precio no entero, cero, negativo o un modo de venta o estado desconocido, **cuando** el
   comerciante guarda, **entonces** se rechaza con un error de validación que indica el campo.
6. **Dado** un comerciante cuyo puesto no está ACTIVO, o cuya cuenta no está activa, **cuando** intenta crear,
   editar, desactivar, reactivar o ajustar el stock de un producto, **entonces** se rechaza indicando el motivo
   y no hay cambios; sí puede consultar.
7. **Dado** dos productos con el mismo nombre en el mismo puesto, **cuando** se crea el segundo con otra
   presentación, **entonces** se permite; con el mismo nombre y la misma presentación, se rechaza.

---

### Historia 3 - El comerciante sube imágenes de sus productos y de su tienda (Prioridad: P1)

El comerciante elige una foto en el celular, la app la reduce a WebP de 1280 px, la sube y la asocia al
producto. Cada producto tiene hasta 3 imágenes y una es la principal; puede cambiar la principal y quitar
imágenes. La tienda tiene una imagen propia con el mismo flujo. Cuando no hay imagen se muestra un marcador
genérico.

**Por qué esta prioridad**: un catálogo de verduras sin fotos no se vende; es parte del camino crítico.

**Prueba independiente**: crear un producto, subirle una foto desde un celular de 375 px y verla como imagen
principal en la lista de su puesto.

**Escenarios de aceptación**:

1. **Dado** un producto propio con menos de 3 imágenes, **cuando** el comerciante pide permiso de subida
   indicando tipo y tamaño válidos, **entonces** recibe una dirección de subida de un solo uso y una ruta bajo
   su puesto; tras subir y confirmar, la imagen queda registrada.
2. **Dado** una confirmación con una ruta de otro puesto, o de un objeto que no existe, **cuando** el
   comerciante confirma, **entonces** se rechaza y no se registra nada.
3. **Dado** un archivo de más de 2 MB o de un tipo distinto de JPG, PNG o WebP, **cuando** se pide el permiso de
   subida, **entonces** se rechaza con error de validación sin emitir permiso.
4. **Dado** un producto con 3 imágenes, **cuando** se pide otro permiso de subida, **entonces** se rechaza.
5. **Dado** un producto sin imágenes, **cuando** se registra la primera, **entonces** es la principal; el
   comerciante puede designar otra como principal y siempre hay exactamente una.
6. **Dado** un producto con imágenes, **cuando** el comerciante quita una, **entonces** deja de asociarse y su
   archivo se borra del almacenamiento; si era la principal, otra pasa a serlo.
7. **Dado** una tienda propia, **cuando** el comerciante sube su imagen con el mismo flujo, **entonces** queda
   como imagen de la tienda y reemplaza (y borra) la anterior.
8. **Dado** un producto o tienda sin imagen, **cuando** se muestra, **entonces** aparece el marcador genérico.

---

### Historia 4 - El comerciante ajusta el stock con motivo (Prioridad: P2)

El comerciante corrige la cantidad disponible de un producto (por ejemplo, llegó mercadería o se malogró una
parte) indicando el motivo. La cantidad está en kilos o en unidades según el modo de venta, con hasta 3
decimales.

**Por qué esta prioridad**: el stock inicial ya se fija al crear; el ajuste cubre el día a día y deja
trazabilidad, pero la venta no depende de él hasta las specs 005 y 006.

**Prueba independiente**: ajustar el stock de un producto por kilo de 10,000 a 8,500 kg con el motivo "merma" y
ver el registro de auditoría con ambos valores.

**Escenarios de aceptación**:

1. **Dado** un producto propio, **cuando** el comerciante fija un nuevo stock válido con un motivo, **entonces**
   el stock cambia y se audita con el valor anterior, el nuevo y el motivo.
2. **Dado** un stock negativo, con más de 3 decimales, fuera de rango, un producto por unidad con fracción, o
   un motivo vacío o demasiado corto, **cuando** se envía, **entonces** se rechaza sin cambios.
3. **Dado** un ajuste al mismo valor que ya tiene el producto, **cuando** se envía, **entonces** responde sin
   cambios ni auditoría.
4. **Dado** dos ajustes simultáneos sobre el mismo producto, **cuando** se procesan, **entonces** ambos quedan
   auditados encadenados (el anterior del segundo es el nuevo del primero) y el stock final es el del último.

---

### Historia 5 - Aislamiento entre comerciantes (RB-01) (Prioridad: P1)

Un comerciante solo ve y modifica los productos, imágenes y stock de sus propios puestos. Cualquier acceso a
un puesto ajeno, inexistente o recién quitado recibe la misma respuesta 403 y se audita.

**Por qué esta prioridad**: es una regla no negociable de la constitución (principio IX) y de la ficha (RB-01).

**Prueba independiente**: con dos comerciantes, cada uno intenta cada operación de producto, imagen y stock
sobre el puesto del otro y sobre un puesto inexistente; todas responden el mismo 403 sin efecto.

**Escenarios de aceptación**:

1. **Dado** el puesto B de otro comerciante, **cuando** el comerciante A lista, crea, edita, desactiva,
   reactiva o ajusta stock de productos de B, o pide permiso de subida, confirma o quita imágenes en B,
   **entonces** recibe 403 idéntico al de un puesto inexistente, sin cambios, y se audita ACCESO_DENEGADO sin
   datos del puesto ajeno.
2. **Dado** un producto de B, **cuando** A lo pide usando su propio puesto en la ruta, **entonces** recibe 404
   `NO_ENCONTRADO`, igual que para un producto inexistente, sin revelar nada del producto de B.
3. **Dado** un comerciante al que acaban de quitar el puesto, **cuando** usa su sesión aún vigente, **entonces**
   recibe 403 en su siguiente petición.
4. **Dado** un cuerpo inválido y un puesto ajeno, **cuando** se envía, **entonces** responde 400 de validación
   (no 403), igual que para un puesto propio.
5. **Dado** una ruta de subida o de confirmación que apunta al puesto de otro, **cuando** A la usa en su propio
   puesto, **entonces** se rechaza y no se registra ni se borra nada.

---

### Casos límite

- Subir dos veces el mismo archivo, o confirmar dos veces la misma ruta: la segunda confirmación no duplica la
  imagen.
- Se pide permiso de subida, el archivo nunca se sube y no se confirma: no hay efecto visible; el objeto
  huérfano no se asocia a nada.
- Se sube un archivo y se confirma una ruta distinta de la emitida: se rechaza.
- Confirmaciones simultáneas que superarían las 3 imágenes: solo se aceptan hasta 3.
- Quitar una imagen cuyo archivo ya no existe en el almacenamiento: la imagen se desasocia igual y el fallo
  queda registrado, sin error visible al comerciante.
- Se desactiva una categoría usada por productos activos: los productos no se ven afectados.
- El puesto pasa a SUSPENDIDO, INACTIVO o pierde su comerciante: los productos y el stock se conservan
  intactos, pero no pueden modificarse hasta que el puesto vuelva a estar ACTIVO con comerciante activo.
- Un producto por kilo con stock fraccionario (2,350 kg) y uno por unidad con stock entero.
- Precio mayor que S/ 99 999,99 o stock mayor que 9 999 999,999: se rechaza.
- Nombres con tildes, "ñ" y espacios repetidos: se normalizan los espacios y se conservan los caracteres.
- Falla el almacenamiento de archivos: la gestión de productos sin imágenes sigue funcionando; la subida
  responde un error claro y reintentable.

## Requisitos _(obligatorio)_

### Requisitos funcionales

**Categorías**

- **FR-001**: El admin MUST poder crear, listar, renombrar, activar y desactivar categorías globales. Una
  categoría tiene nombre (de 2 a 50 caracteres, único sin distinguir mayúsculas ni espacios extremos) y estado
  activa o inactiva. Se crea activa. No se eliminan.
- **FR-002**: El comerciante MUST poder listar las categorías activas para elegirlas; MUST NOT poder crearlas,
  cambiarlas ni ver las inactivas. Cliente y repartidor no tienen acceso en esta spec.
- **FR-003**: Una categoría inactiva MUST NOT poder asignarse a un producto nuevo ni a uno existente que cambie
  de categoría; los productos que ya la tienen la conservan y siguen visibles y editables en lo demás.

**Productos**

- **FR-004**: Un comerciante MUST poder crear productos en sus puestos indicando: nombre (de 2 a 80
  caracteres), descripción opcional (hasta 500), categoría activa, modo de venta (POR_UNIDAD o POR_KILO),
  presentación (texto corto de 1 a 30 caracteres, por ejemplo "atado" o "bolsa 1 kg"), precio y stock inicial.
- **FR-005**: El precio MUST guardarse como entero en céntimos, mayor que cero y hasta 9 999 999 (S/ 99
  999,99). La interfaz muestra soles con dos decimales.
- **FR-006**: Un producto MUST tener exactamente uno de dos estados: ACTIVO o INACTIVO. Se crea ACTIVO. No
  existe borrado de productos; el comerciante MUST poder desactivar y reactivar.
- **FR-007**: En un mismo puesto no MUST existir dos productos con el mismo nombre y la misma presentación
  (sin distinguir mayúsculas ni espacios extremos).
- **FR-008**: El comerciante MUST poder editar nombre, descripción, categoría, presentación y precio. El modo
  de venta MUST NOT cambiar después de crear el producto (cambiaría el significado del stock).
- **FR-009**: El comerciante MUST poder listar los productos de cada uno de sus puestos, con filtro por estado
  y por categoría y búsqueda por nombre, e incluir su imagen principal y su stock.
- **FR-010**: El sistema MUST NOT permitir crear, editar, desactivar, reactivar ni ajustar el stock de
  productos si el puesto no está ACTIVO o si la cuenta de su comerciante no está activa; consultar sí está
  permitido. El rechazo indica el motivo.

**Stock**

- **FR-011**: Cada producto MUST tener una cantidad en stock con tres decimales, mayor o igual a cero y hasta
  9 999 999,999: kilos si se vende por kilo, unidades si se vende por unidad. En productos por unidad la
  cantidad MUST ser entera.
- **FR-012**: El comerciante MUST poder ajustar el stock fijando un nuevo valor y un motivo (de 5 a 200
  caracteres). Cada ajuste MUST auditarse con valor anterior, valor nuevo y motivo. Un ajuste al valor actual
  no cambia ni audita nada.
- **FR-013**: Los ajustes concurrentes sobre un mismo producto MUST serializarse, de modo que cada uno
  registre el valor anterior real. El stock nunca MUST quedar negativo.
- **FR-014**: Esta spec NO descuenta stock por pedidos ni lo reserva (RB-02, RB-03: specs 005 y 006).

**Imágenes**

- **FR-015**: Para subir una imagen (de producto o de tienda), el comerciante MUST pedir un permiso a la API,
  indicando tipo (JPG, PNG o WebP) y tamaño (hasta 2 MB). La API valida el cuerpo, comprueba la propiedad del
  puesto y la cuota, y devuelve una dirección de subida de un solo uso y una ruta que empieza por el puesto
  (`puestos/{puestoId}/…`). El nombre del objeto lo decide la API, nunca el cliente.
- **FR-016**: Tras subir, el cliente MUST confirmar con la ruta. La API MUST verificar que la ruta pertenece al
  puesto de la petición y al producto o tienda indicados (la ruta lo codifica) y que el objeto existe en el almacenamiento
  (con tipo y tamaño permitidos) antes de registrarla. Una confirmación repetida no duplica la imagen.
- **FR-017**: Un producto MUST tener como máximo 3 imágenes y, si tiene alguna, exactamente una principal. La
  primera registrada es la principal; el comerciante MUST poder designar otra.
- **FR-018**: El comerciante MUST poder quitar imágenes: se desasocian y se borra su archivo del
  almacenamiento. Si era la principal, otra pasa a serlo. Un fallo al borrar el archivo no impide la
  desasociación y se registra.
- **FR-019**: La tienda MUST tener una imagen opcional con el mismo flujo de FR-015 a FR-018 (una sola;
  reemplazarla borra la anterior). Las imágenes MUST ser de lectura pública; la escritura solo ocurre mediante
  el permiso de subida o la API.
- **FR-020**: El cliente MUST reducir la imagen a WebP con lado máximo de 1280 px antes de subir y avisar si el
  resultado supera 2 MB. La API no confía en esta compresión y revalida tipo y tamaño.
- **FR-021**: Cuando un producto o tienda no tiene imagen, las pantallas MUST mostrar un marcador genérico.

**Propiedad y permisos (RB-01)**

- **FR-022**: Toda operación de comerciante sobre productos, imágenes de productos, imagen de tienda y stock
  MUST pasar por la misma comprobación de propiedad del puesto de la spec 002 (`AccesoPuestos`): sin
  propiedad vigente, 403 `ACCESO_DENEGADO` idéntico para puesto ajeno, inexistente, recién quitado o con id no
  UUID, sin `details`, y con un registro ACCESO_DENEGADO que no contiene datos del puesto ajeno.
- **FR-023**: Un producto MUST pertenecer al puesto de la ruta. Si el puesto es propio y el producto no existe
  en él (inexistente o de otro puesto), la respuesta es 404 `NO_ENCONTRADO`, idéntica en ambos casos
  y sin datos del producto ajeno.
- **FR-024**: La validación del cuerpo (400 `VALIDACION`) MUST ejecutarse antes de la comprobación de
  propiedad (403); depende solo del cuerpo, es igual para puestos propios, ajenos o inexistentes y no se
  audita como ACCESO_DENEGADO.
- **FR-025**: Las operaciones de categorías MUST ser exclusivas del admin (salvo listar las activas, que
  también puede el comerciante); las de productos, imágenes y stock, del comerciante. Otro rol recibe 403 sin
  efecto.

**Auditoría (RB-12)**

- **FR-026**: Se MUST auditar, con actor, entidad, resultado y detalles: `CATEGORIA_CREADA`,
  `CATEGORIA_RENOMBRADA`, `CATEGORIA_ACTIVADA`, `CATEGORIA_DESACTIVADA`, `PRODUCTO_CREADO`,
  `PRODUCTO_ACTUALIZADO` (con precio anterior y nuevo si cambió), `PRODUCTO_DESACTIVADO`,
  `PRODUCTO_ACTIVADO`, `STOCK_AJUSTADO` (anterior, nuevo y motivo), `IMAGEN_SUBIDA` e `IMAGEN_QUITADA`
  (puesto, producto o tienda y ruta), además de `ACCESO_DENEGADO` en los rechazos por propiedad. Cada registro
  se confirma o revierte junto con la operación.
- **FR-027**: Los detalles de auditoría MUST NOT incluir datos de otro puesto ni direcciones de subida
  firmadas.

**Datos y pantallas**

- **FR-028**: Los cambios de esquema MUST ser aditivos: no modifican ni borran datos existentes. Los datos de
  puestos, tiendas y usuarios actuales (en producción, el sector Frutas con los puestos FRU-01 y FRU-02)
  MUST quedar intactos.
- **FR-029**: Las pantallas MUST ser usables sin desplazamiento horizontal de 360 a 412 px: para el
  comerciante, lista de productos de un puesto, crear y editar producto, gestión de imágenes y ajuste de
  stock; para el admin, gestión de categorías. La tienda del comerciante gana el control de imagen.
- **FR-030**: Los errores MUST usar el formato uniforme `{ statusCode, code, message, details? }` de la spec
  001 y los mensajes MUST estar en español.

### Entidades clave

- **Categoría**: clasificación global de productos. Atributos: nombre único, estado activa o inactiva, fechas.
- **Producto**: artículo que vende un puesto. Atributos: puesto, categoría, nombre, descripción, modo de venta
  (por unidad o por kilo), presentación, precio en céntimos, estado (ACTIVO o INACTIVO), stock, fechas.
- **Imagen de producto**: foto asociada a un producto. Atributos: producto, ruta en el almacenamiento, orden,
  si es la principal, fecha de alta. Máximo 3 por producto.
- **Imagen de tienda**: la imagen única de la tienda de un puesto (el campo ya existe desde la spec 002).
- **Ajuste de stock**: registro auditado con producto, valor anterior, valor nuevo, motivo, comerciante y
  fecha.

## Criterios de éxito _(obligatorio)_

### Resultados medibles

- **SC-001**: El 100 % de las operaciones de comerciante sobre productos, imágenes y stock invocadas sobre un
  puesto ajeno o inexistente responden 403 idéntico, sin cambios y con su intento auditado, comprobado con una
  prueba de integración por cada operación (RB-01).
- **SC-002**: El 100 % de las operaciones reservadas a un rol invocadas por otro rol responden 403 sin efecto.
- **SC-003**: Un comerciante crea un producto con una foto desde un celular de 375 px en menos de 2 minutos.
- **SC-004**: El 100 % de las confirmaciones de imagen con una ruta de otro puesto, de un objeto inexistente o
  que superaría las 3 imágenes se rechazan sin registrar nada.
- **SC-005**: El 0 % de los productos tiene precio no entero o menor o igual a cero, stock negativo o más de 3
  imágenes en ningún estado final, incluso con peticiones simultáneas.
- **SC-006**: El 100 % de las acciones auditables de FR-026 generan su registro con todos los datos exigidos y
  ninguno contiene direcciones de subida firmadas.
- **SC-007**: La lista de 200 productos de un puesto se muestra completa con sus miniaturas en menos de 3
  segundos en un celular con conexión móvil.
- **SC-008**: El 100 % de las pantallas de esta spec se usan sin desplazamiento horizontal a 360, 375 y 412 px.
- **SC-009**: Tras aplicar la migración, los datos previos (sector Frutas, FRU-01, FRU-02, usuarios, tiendas y
  auditoría) permanecen idénticos.
- **SC-010**: Dos ajustes de stock simultáneos sobre un producto dejan dos registros de auditoría con
  anterior→nuevo encadenado en el 100 % de las ejecuciones.

## Supuestos

- **Modo rápido**: sin ronda de clarify; las decisiones de la sección Clarifications las dio el usuario. El
  e2e de navegador cubre solo el camino crítico (crear un producto con imagen y verlo en su puesto, a 375
  px); RB-01, validaciones, firma de subida y stock se cubren con pruebas unitarias y de integración.
- **Fusión de specs**: esta spec reúne lo que el plan original separaba en catálogo (003) e inventario (004).
  Las specs siguientes se renumeran a partir de la 004; el plan de 30 días se actualiza en el cierre.
- **Stock en el producto**: no hay tabla de movimientos de inventario propia; la trazabilidad del ajuste es el
  registro de auditoría. Un historial navegable de movimientos queda para una spec posterior si hace falta.
- **Stock inicial**: se fija al crear el producto y se audita como parte de `PRODUCTO_CREADO`; no genera un
  `STOCK_AJUSTADO`.
- **Sin visibilidad pública del catálogo**: los productos solo los ve su comerciante. El marketplace del
  cliente es de la spec 005. Las imágenes son de lectura pública por su dirección, pero no hay listado público.
- **Moneda**: soles peruanos (PEN); el precio en céntimos es un entero.
- **Imagen huérfana**: un archivo subido y nunca confirmado puede quedar en el almacenamiento; limpiarlos es
  un trabajo de mantenimiento posterior y no afecta a la corrección.
- **Entorno sin almacenamiento real**: en desarrollo local y en pruebas el almacenamiento de archivos se
  sustituye por un doble; la verificación con el almacenamiento real se hace a mano al cierre.
- **Datos de prueba**: la semilla local y las pruebas usan nombres realistas (categorías Frutas, Verduras,
  Tubérculos, Abarrotes; productos como "Plátano de seda", "Papaya", "Limón sutil", "Palta fuerte") en el
  sector Frutas con los puestos FRU-01 y FRU-02; en producción esos datos se crean desde las pantallas.
- **Fuera de alcance**: descuento y reserva de stock (specs 005 y 006), promociones, variantes de producto,
  códigos de barras, importación masiva, vista del cliente y búsqueda pública, historial navegable de
  movimientos de stock, consulta de productos o edición por el admin y limpieza de imágenes huérfanas.
