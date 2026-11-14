# Especificación de funcionalidad: Mercado, puestos, comerciantes y tiendas virtuales

**Rama**: `002-mercado-puestos`

**Creada**: 2026-11-11

**Estado**: Aprobada (2026-11-11)

**Entrada**: descripción del usuario: "Spec 002 mercado-puestos, en MODO RÁPIDO (máximo 5 preguntas en
clarify; e2e solo de caminos críticos y RB-01; reutilizar los patrones de la 001: guards por rol, auditoría,
transacciones, errores uniformes). Alcance: mercado y puestos (sectores, código único, ubicación sector +
número, estado ACTIVO/INACTIVO/SUSPENDIDO, plano digital básico como lista agrupada por sector), comerciantes
asociados por el admin a uno o más puestos, trabajadores de puesto, tienda virtual por puesto (nombre,
descripción, horario, abierta/cerrada, imagen opcional). RB-01 con e2e de acceso a puestos ajenos en cada
endpoint. Pantallas móviles primero." (descripción completa en el mensaje original de `/speckit-specify`).

**Referencias**: ficha maestra (secciones 3, 4 — módulos 2, 3 y 4 —, 5 — RB-01 y RB-12 — y 13), ADR-007
(un único comerciante por puesto), spec 001 (roles, alta de usuarios por el admin, permisos, auditoría y
formato de errores), constitución (principios II, VII, VIII, IX, XI y XII).

## Clarifications

### Session 2026-11-11

- Q: La descripción incluye "trabajadores de puesto", pero ADR-007 los eliminó de la V1. ¿Se incluyen? →
  A: No. Se respeta ADR-007: cada puesto lo gestiona un único comerciante. La relación puesto → comerciante
  se modela de forma explícita para no impedir colaboradores en el futuro.
- Q: ¿Qué responde un acceso de un comerciante a un puesto o tienda que no es suyo: 404 (como si no
  existiera) o 403? → A: 403 "acceso denegado", como fija la constitución (principio IX), y se audita como
  intento denegado.
- Q: ¿La tienda se abre y cierra sola según el horario? → A: No. El horario es informativo y la apertura es
  manual del comerciante (FR-020).
- Q: ¿Puede el admin editar el contenido de una tienda? → A: No. El admin solo consulta; para retirar una
  tienda suspende el puesto (FR-024).
- Q: ¿Qué pasa con una tienda abierta si se suspende la cuenta de su comerciante (spec 001)? → A: Deja de
  contar como abierta mientras la cuenta no esté activa, sin modificar ningún dato; al reactivarse la cuenta
  vuelve a contar como abierta (FR-022).
- Q: ¿Qué pasa al quitar el comerciante de un puesto ACTIVO? → A: El puesto pasa a INACTIVO y la tienda se
  cierra en la misma transacción que la desasociación, y los tres cambios quedan auditados (FR-014).
- Q: ¿Se aprueba la condición previa añadida a la spec 001 (FR-024 de la 001: un comerciante con puestos no
  cambia de rol)? → A: Sí, con su prueba de extremo a extremo (FR-016, SC-010).
- Q: Al reasignar un puesto a otro comerciante, ¿la tienda abierta sigue abierta? → A: No. Se cierra en la
  misma transacción que la reasignación y queda auditada, igual que al quitar el comerciante; la abre después
  el nuevo comerciante (FR-014).

## Decisiones de implementación

Decisiones tomadas al implementar la fase 3 (2026-11-11) que la spec no fijaba; forman parte del
comportamiento observable y las cubren las pruebas de `market-puestos.e2e-spec.ts` y `tienda.spec.ts`.

- **Orden natural del plano (FR-009):** dentro de cada sector, los puestos se ordenan por número en orden
  natural: primero por longitud y después alfabéticamente, de modo que "2" va antes que "12" y "12" antes
  que "12A". Los sectores se ordenan por nombre sin distinguir mayúsculas.
- **Sectores vacíos visibles (FR-009, FR-010):** sin filtro de estado, el plano muestra todos los sectores,
  también los que no tienen puestos (con la lista vacía), para que el admin vea la estructura completa del
  mercado. Con filtro de estado solo aparecen los sectores que tienen algún puesto en ese estado. Con filtro
  de sector aparece solo ese sector, aunque esté vacío.
- **Prioridad de motivos de tienda cerrada (FR-022):** cuando una tienda no cuenta como abierta por varias
  razones, se informa una sola, en este orden: `PUESTO_SUSPENDIDO`, `SIN_COMERCIANTE`, `PUESTO_INACTIVO`,
  `COMERCIANTE_SUSPENDIDO`, `COMERCIANTE_PENDIENTE` y, por último, `MARCADA_CERRADA`. Prevalecen los motivos
  del puesto sobre los de la cuenta del comerciante, y estos sobre que el comerciante la tenga marcada como
  cerrada, porque son los que el comerciante no puede resolver por sí mismo.
- **Escrituras de la tienda según el estado del puesto (FR-021, fase 5):** con el puesto SUSPENDIDO la tienda
  es de solo lectura también para cerrarla (409 `PUESTO_SUSPENDIDO`; ya está cerrada por FR-007). Con el
  puesto INACTIVO, cerrar responde 200 sin cambios (ya está cerrada). Pedir el estado de apertura que ya tiene
  la tienda responde 200 sin cambios ni auditoría.
- **Id que no es UUID en `/me/stalls/{id}…` (FR-026, fase 6):** recibe el mismo 403 que un puesto ajeno o
  inexistente, en vez de un 400, para que ninguna respuesta distinga los casos.
- **Cuerpo inválido en `PUT /me/stalls/{id}/store…` (FR-026, 2026-11-13):** la validación del cuerpo (400
  `VALIDACION`) va antes que la comprobación de pertenencia (403); depende solo del cuerpo, es igual para un
  puesto propio, ajeno o inexistente, no revela nada y no se audita como `ACCESO_DENEGADO`.
- **Auditoría de un id que no es UUID (FR-026, FR-029, 2026-11-11):** el intento se audita siempre con
  exactamente un registro `ACCESO_DENEGADO`, aunque el id sea vacío, de solo espacios o muy largo. Si el id
  pedido es un UUID, `entidadId` es ese id, como hasta ahora. Si no lo es, `entidadId` es el marcador fijo
  `ID_NO_VALIDO` y los detalles llevan `idPedido` con el id recortado a 64 caracteres. En todos los registros
  `ACCESO_DENEGADO` (los de esta spec y los del guard de roles de la 001), `ruta` se recorta a 256 caracteres.
  Así un texto arbitrario de quien hace la petición no hace crecer sin límite `audit_log` ni su índice, ni
  deja el intento sin registrar. La respuesta sigue siendo el mismo 403.

## Escenarios de usuario y pruebas _(obligatorio)_

### Historia 1 - El admin organiza el mercado en sectores y puestos (Prioridad: P1)

El admin registra los sectores del mercado (por ejemplo "Carnes", "Verduras", "Abarrotes") y, dentro de cada
sector, los puestos con su código único y su número. Consulta el plano digital: la lista de todos los puestos
agrupados por sector y ordenados por número, con su estado y su comerciante. Puede corregir los datos de un
sector o puesto y cambiar el estado de un puesto (ACTIVO, INACTIVO, SUSPENDIDO).

**Por qué esta prioridad**: sin puestos no hay a qué asociar comerciantes, tiendas ni, después, productos
(spec 003). Es la base de todo el catálogo.

**Prueba independiente**: con una cuenta admin, crear dos sectores y tres puestos, abrir el plano digital y
comprobar que los puestos aparecen agrupados por sector, ordenados por número y con su estado.

**Escenarios de aceptación**:

1. **Dado** un admin, **cuando** crea un sector con un nombre que no existe, **entonces** el sector queda
   registrado y aparece en el plano sin puestos.
2. **Dado** un sector existente, **cuando** el admin crea otro con el mismo nombre (sin distinguir mayúsculas
   ni espacios extremos), **entonces** se rechaza indicando que el nombre ya está en uso.
3. **Dado** un admin, **cuando** crea un puesto indicando código, sector y número, **entonces** el puesto queda
   registrado en estado INACTIVO, sin comerciante, con su tienda virtual creada y cerrada.
4. **Dado** un puesto con código "C-01", **cuando** el admin crea otro con el código "c-01", **entonces** se
   rechaza indicando que el código ya está en uso.
5. **Dado** un puesto con número "12" en el sector Carnes, **cuando** el admin crea o mueve otro puesto al
   número "12" del mismo sector, **entonces** se rechaza; en otro sector sí se permite.
6. **Dado** un admin, **cuando** abre el plano digital, **entonces** ve todos los puestos agrupados por sector
   (sectores en orden alfabético, puestos por número), con código, número, estado, nombre de la tienda,
   abierta o cerrada, y comerciante asociado o "sin comerciante".
7. **Dado** un puesto, **cuando** el admin lo pasa a SUSPENDIDO, **entonces** debe indicar un motivo, la tienda
   queda cerrada y el cambio se audita con el estado anterior, el nuevo y el motivo.
8. **Dado** un sector con puestos, **cuando** el admin intenta eliminarlo, **entonces** se rechaza; un sector
   sin puestos sí puede eliminarse.

---

### Historia 2 - El admin asocia un comerciante a sus puestos (Prioridad: P1)

El admin asocia a un puesto un usuario con rol comerciante, ya existente o creado en ese momento con el alta
de usuarios de la spec 001. Un comerciante puede tener varios puestos; un puesto tiene como máximo un
comerciante. El admin también puede quitar o cambiar el comerciante de un puesto.

**Por qué esta prioridad**: el comerciante solo puede gestionar su tienda (y en las specs 003 y 004 sus
productos e inventario) si está asociado a un puesto.

**Prueba independiente**: crear un comerciante desde la spec 001, asociarlo a dos puestos y comprobar que, al
iniciar sesión, ve exactamente esos dos puestos.

**Escenarios de aceptación**:

1. **Dado** un puesto sin comerciante y un usuario con rol comerciante (activo o pendiente de activación),
   **cuando** el admin los asocia, **entonces** el puesto muestra a ese comerciante y la asociación se audita.
2. **Dado** un usuario con otro rol (cliente, repartidor o admin), **cuando** el admin intenta asociarlo a un
   puesto, **entonces** se rechaza indicando que el usuario no es comerciante.
3. **Dado** un puesto con comerciante, **cuando** el admin lo reasigna a otro comerciante indicando un motivo,
   **entonces** el anterior deja de ver el puesto en su siguiente petición y el nuevo lo ve; la tienda se
   cierra en la misma operación; se audita con el comerciante anterior, el nuevo y el motivo, y el cierre de
   la tienda queda auditado.
4. **Dado** un puesto con comerciante, **cuando** el admin quita la asociación indicando un motivo, **entonces**
   el puesto queda sin comerciante, su tienda se cierra y, si estaba ACTIVO, pasa a INACTIVO, todo en una
   sola operación; se auditan la desasociación, el cambio de estado y el cierre de la tienda.
5. **Dado** un comerciante asociado a uno o más puestos, **cuando** el admin intenta cambiarle el rol
   (spec 001, FR-024), **entonces** se rechaza indicando que primero debe quitarse de sus puestos.
6. **Dado** un puesto sin comerciante, **cuando** el admin intenta pasarlo a ACTIVO, **entonces** se rechaza:
   un puesto activo siempre tiene comerciante.
7. **Dado** dos admins que asocian a la vez comerciantes distintos al mismo puesto sin comerciante, **cuando**
   ambas operaciones terminan, **entonces** solo se aplica una y la otra se rechaza por conflicto.

---

### Historia 3 - El comerciante gestiona "Mi puesto / Mi tienda" desde el celular (Prioridad: P1)

El comerciante inicia sesión y ve sus puestos con su sector, número, código y estado. Elige uno y edita su
tienda virtual: nombre, descripción, horario de atención por día de la semana e imagen (opcional). Abre o
cierra la tienda con un solo toque.

**Por qué esta prioridad**: es la presencia digital del puesto que verá el cliente en el marketplace
(spec 005) y el entregable del día D5 del plan.

**Prueba independiente**: con un comerciante asociado a un puesto ACTIVO, desde un celular de 375 px editar el
nombre, la descripción y el horario de la tienda, abrirla y comprobar que los cambios se guardan.

**Escenarios de aceptación**:

1. **Dado** un comerciante con dos puestos, **cuando** abre "Mi puesto", **entonces** ve solo esos dos puestos;
   con un solo puesto entra directamente a él.
2. **Dado** un comerciante sin puestos, **cuando** abre "Mi puesto", **entonces** ve un aviso de que aún no
   tiene puestos asignados y que debe contactar a la administración.
3. **Dado** un puesto ACTIVO del comerciante, **cuando** edita nombre, descripción y horario con datos válidos,
   **entonces** los cambios se guardan y se auditan con los valores anterior y nuevo.
4. **Dado** un horario con una hora de apertura igual o posterior a la de cierre en algún día, **cuando** el
   comerciante lo guarda, **entonces** se rechaza indicando el día afectado.
5. **Dado** un puesto ACTIVO, **cuando** el comerciante abre o cierra la tienda, **entonces** el estado cambia
   y se audita.
6. **Dado** un puesto INACTIVO, **cuando** el comerciante edita su tienda, **entonces** puede guardar los
   cambios, pero no puede abrirla: se le indica que el puesto no está activo.
7. **Dado** un puesto SUSPENDIDO, **cuando** el comerciante lo consulta, **entonces** ve la tienda en solo
   lectura con el aviso de suspensión; cualquier intento de editarla o abrirla se rechaza.

---

### Historia 4 - Aislamiento entre comerciantes (RB-01) (Prioridad: P1)

Un comerciante solo ve y modifica sus propios puestos y tiendas. Si intenta consultar o modificar un puesto o
una tienda ajena, por ejemplo cambiando el identificador en la petición, el sistema responde "acceso denegado"
(403), no cambia nada y registra el intento en auditoría. El admin ve todos los puestos y tiendas.

**Por qué esta prioridad**: RB-01 es una regla crítica de la ficha y la condición para que cada puesto mantenga
su independencia dentro de la plataforma.

**Prueba independiente**: con dos comerciantes A y B, cada uno con su puesto, invocar desde A cada acción de
comerciante sobre el puesto y la tienda de B y comprobar el 403, la ausencia de cambios y el registro de
auditoría.

**Escenarios de aceptación**:

1. **Dado** el comerciante A, **cuando** consulta el puesto o la tienda del comerciante B, **entonces** recibe
   403 y la respuesta no contiene ningún dato del puesto de B.
2. **Dado** el comerciante A, **cuando** intenta editar la tienda de B o abrirla o cerrarla, **entonces** recibe
   403, la tienda de B no cambia y se registra un intento denegado con A como actor y el puesto de B como
   entidad.
3. **Dado** el comerciante A, **cuando** usa un identificador de puesto que no existe, **entonces** recibe la
   misma respuesta 403 que con un puesto ajeno, para que no pueda deducir qué puestos existen.
4. **Dado** un comerciante al que el admin acaba de quitar un puesto, **cuando** hace su siguiente petición
   sobre ese puesto, **entonces** recibe 403.
5. **Dado** un comerciante, **cuando** invoca una acción reservada al admin (sectores, alta o cambio de
   puestos, asociaciones, cambio de estado, plano completo), **entonces** recibe 403 (spec 001, FR-030).
6. **Dado** un admin, **cuando** consulta cualquier puesto o tienda, **entonces** ve sus datos completos.

---

### Casos límite

- **Puesto sin comerciante**: no puede estar ACTIVO ni tener la tienda abierta. Quitar el comerciante de un
  puesto ACTIVO lo pasa a INACTIVO y cierra la tienda en la misma operación.
- **Reasignación**: el puesto conserva su estado, pero la tienda se cierra en la misma operación; el nuevo
  comerciante decide cuándo abrirla.
- **Cambio de estado del puesto**: pasar a INACTIVO o SUSPENDIDO cierra la tienda en la misma operación. Pasar
  a ACTIVO no la abre: la abre el comerciante. Salir de SUSPENDIDO exige motivo, igual que entrar.
- **Mismo estado**: pedir un cambio al estado que ya tiene el puesto se rechaza sin cambios ni auditoría de
  cambio.
- **Comerciante suspendido (spec 001)**: no puede iniciar sesión; sus puestos y tiendas se conservan sin
  cambios, pero sus tiendas dejan de contar como abiertas mientras la cuenta no esté activa (FR-022). Al
  reactivarse la cuenta, la tienda que estaba abierta vuelve a contar como abierta. El admin decide si
  suspende o reasigna el puesto.
- **Comerciante pendiente de activación**: puede asociarse; verá sus puestos al activar la cuenta.
- **Asociar al mismo comerciante**: asociar un puesto al comerciante que ya tiene se rechaza sin cambios.
- **Peticiones simultáneas**: dos ediciones de la misma tienda a la vez terminan con una de las dos versiones
  completas, nunca con campos mezclados. Una reasignación simultánea a una edición del comerciante anterior
  hace que la edición se aplique antes de la reasignación o se rechace con 403 después.
- **Movimiento de sector**: el admin puede mover un puesto a otro sector si el número está libre allí; el
  código no cambia.
- **Código del puesto**: no se puede cambiar después de crearlo, porque lo usarán pedidos y reportes.
- **Eliminación**: los puestos no se eliminan (se usa INACTIVO) para conservar la historia; solo se eliminan
  sectores vacíos.
- **Imagen** (corregido el 2026-11-14): en la 002 el campo de imagen queda vacío; la subida, la imagen y el
  marcador genérico llegan con la Spec 003 (reutiliza su subida).
- **Textos**: espacios al inicio y al final se recortan; un nombre que queda vacío se rechaza.

## Requisitos _(obligatorio)_

### Requisitos funcionales

**Sectores**

- **FR-001**: El admin MUST poder crear, listar, renombrar y eliminar sectores. Un sector tiene nombre (de 2 a
  50 caracteres, único sin distinguir mayúsculas ni espacios extremos) y una descripción opcional (hasta 200
  caracteres).
- **FR-002**: Un sector con puestos MUST NOT poder eliminarse.

**Puestos**

- **FR-003**: El admin MUST poder crear puestos indicando código, sector y número. El código MUST ser único en
  todo el mercado sin distinguir mayúsculas, tener de 2 a 12 caracteres (letras, dígitos y guion) y
  guardarse en mayúsculas. El número es un texto corto (de 1 a 10 caracteres, letras, dígitos y guion) único
  dentro de su sector.
- **FR-004**: El código de un puesto MUST NOT cambiar después de su creación. El admin MUST poder cambiar el
  sector y el número cumpliendo la unicidad de FR-003.
- **FR-005**: Un puesto MUST tener exactamente uno de tres estados: ACTIVO, INACTIVO o SUSPENDIDO. Se crea
  INACTIVO. Solo el admin cambia el estado.
- **FR-006**: Las transiciones de estado del puesto MUST validarse en el dominio y cumplir:
  - INACTIVO → ACTIVO solo si el puesto tiene comerciante.
  - Cualquier estado → SUSPENDIDO y SUSPENDIDO → ACTIVO o INACTIVO exigen un motivo de 5 a 500 caracteres.
  - ACTIVO ↔ INACTIVO no exigen motivo, pero lo admiten.
  - Una transición al mismo estado se rechaza. Una transición no permitida se rechaza con error y no se aplica.
- **FR-007**: Pasar un puesto a INACTIVO o SUSPENDIDO MUST cerrar su tienda en la misma operación; si una parte
  falla, no se aplica ninguna.
- **FR-008**: Los puestos MUST NOT eliminarse.

**Plano digital**

- **FR-009**: El admin MUST poder consultar el plano digital: todos los puestos agrupados por sector (sectores
  por nombre, puestos por número), con código, número, estado, nombre de la tienda, si cuenta como abierta
  (FR-022, indicando "comerciante suspendido" cuando ese es el motivo) y comerciante (nombre, email y estado de
  la cuenta) o "sin comerciante". MUST poder filtrarse por sector y por estado.
- **FR-010**: El plano digital es una lista; no incluye mapa gráfico ni coordenadas.

**Comerciantes y asociación**

- **FR-011**: Cada puesto MUST tener como máximo un comerciante; un comerciante puede tener cualquier número de
  puestos. La asociación es una relación explícita entre el puesto y el usuario (ADR-007).
- **FR-012**: El admin MUST poder asociar a un puesto sin comerciante un usuario con rol comerciante en estado
  activo o pendiente de activación. Asociar usuarios de otro rol o suspendidos MUST rechazarse.
- **FR-013**: Desde la pantalla de asociación, el admin MUST poder crear un comerciante nuevo con el alta de
  usuarios de la spec 001 (FR-021 de la 001, con su enlace de activación) y asociarlo al puesto. Si la
  asociación falla, la cuenta creada se conserva y se informa al admin.
- **FR-014**: El admin MUST poder reasignar un puesto a otro comerciante o quitar su comerciante, indicando
  siempre un motivo de 5 a 500 caracteres. Quitar el comerciante de un puesto ACTIVO MUST pasarlo a INACTIVO y
  cerrar su tienda en la misma transacción que la desasociación: o se aplican los tres cambios o ninguno. Cada
  uno queda auditado (FR-029). Reasignar un puesto MUST cerrar su tienda en la misma transacción que la
  reasignación (sin cambiar el estado del puesto), también auditado.
- **FR-015**: Las asociaciones y reasignaciones simultáneas sobre un mismo puesto MUST resolverse de forma que
  solo una se aplique; las demás se rechazan por conflicto sin cambios.
- **FR-016**: Se añade una condición previa a la spec 001 (FR-024): un comerciante con puestos asociados MUST NOT
  poder cambiar de rol; el rechazo indica que primero debe quitarse de sus puestos. Se cubre con una prueba de
  extremo a extremo (SC-010).
- **FR-017**: El sistema MUST conservar el historial de asociaciones de cada puesto: comerciante, desde cuándo,
  hasta cuándo, admin que hizo cada cambio y motivo.

**Tienda virtual**

- **FR-018**: Cada puesto MUST tener exactamente una tienda virtual, creada junto con el puesto, cerrada y con
  el nombre inicial "Puesto <código>".
- **FR-019**: La tienda tiene: nombre (de 2 a 60 caracteres), descripción opcional (hasta 500 caracteres),
  horario de atención semanal, estado abierta o cerrada e imagen opcional (vacía en esta spec).
- **FR-020**: El horario MUST definirse para cada día de la semana como "cerrado" o como un único tramo con hora
  de apertura y de cierre (hora de Lima, con precisión de minutos), donde la apertura es anterior al cierre en
  el mismo día. El horario es informativo: no abre ni cierra la tienda por sí mismo.
- **FR-021**: El comerciante asociado MUST poder editar nombre, descripción y horario de la tienda de su puesto
  cuando el puesto está ACTIVO o INACTIVO, y abrirla o cerrarla solo cuando está ACTIVO. Con el puesto
  SUSPENDIDO, la tienda es de solo lectura para el comerciante.
- **FR-022**: Una tienda marcada como abierta MUST pertenecer siempre a un puesto ACTIVO con comerciante; el
  sistema MUST impedir cualquier combinación que lo incumpla, también con operaciones simultáneas. Además, una
  tienda solo **cuenta como abierta** (para el plano y para las specs posteriores, como el marketplace 005) si
  está marcada como abierta, su puesto está ACTIVO y la cuenta de su comerciante está activa (spec 001). La
  suspensión de la cuenta del comerciante oculta la tienda sin modificar ningún dato del puesto ni de la
  tienda; al reactivarse la cuenta vuelve a contar como abierta.
- **FR-023**: Una edición de la tienda MUST aplicarse completa o no aplicarse; dos ediciones simultáneas no
  pueden mezclar campos.
- **FR-024**: El admin MUST poder consultar cualquier tienda. En esta spec el admin no edita el contenido de
  las tiendas; para retirar una tienda usa el estado del puesto.

**Aislamiento (RB-01) y permisos**

- **FR-025**: Un comerciante MUST poder consultar solo los puestos y tiendas a los que está asociado en el
  momento de la petición, y modificar solo sus tiendas. La pertenencia MUST comprobarse en el servidor en cada
  petición, no solo en la interfaz.
- **FR-026**: Si un comerciante pide un puesto o tienda al que no está asociado, exista o no, el sistema MUST
  responder "acceso denegado" (403) con la misma respuesta en ambos casos, sin ningún dato del puesto, y sin
  producir cambios.
- **FR-027**: Las acciones de esta funcionalidad se permiten así: sectores, alta y edición de puestos, cambio
  de estado, asociaciones, plano digital completo e historial de asociaciones, solo al admin; consulta de sus
  puestos y consulta, edición y apertura o cierre de sus tiendas, al comerciante asociado; consulta de
  cualquier puesto o tienda, al admin. Cliente y repartidor no tienen ninguna acción en esta spec. Una petición
  sin sesión recibe 401 y un rol no permitido recibe 403 (spec 001, FR-030).
- **FR-028**: La interfaz MUST mostrar a cada usuario solo las opciones de su rol y sus puestos, como ayuda de
  usabilidad; esto no sustituye a FR-025 ni a FR-027.

**Auditoría (RB-12) y errores**

- **FR-029**: El sistema MUST registrar en auditoría, con el formato de la spec 001 (FR-035): alta, renombrado
  y eliminación de sector; alta y edición de puesto; cambio de estado del puesto (estado anterior, nuevo y
  motivo); asociación, reasignación y desasociación de comerciante (comerciantes anterior y nuevo, motivo);
  edición de la tienda (valores anteriores y nuevos de los campos cambiados); apertura y cierre de la tienda,
  incluido el cierre automático por FR-007 o FR-014 (desasociación y reasignación); e intentos denegados de FR-026 y FR-027.
- **FR-030**: Si una acción auditable de esta spec se completa, su registro MUST quedar guardado en la misma
  operación; no puede existir un cambio completado sin su registro.
- **FR-031**: Los errores MUST usar el formato uniforme de la plataforma, con mensajes en español que indiquen
  el campo afectado y sin detalles técnicos. Los rechazos por regla (por ejemplo, activar un puesto sin
  comerciante) y los conflictos (código o número en uso, asociación simultánea) se distinguen de los errores de
  validación.

**Pantallas**

- **FR-032**: El comerciante MUST tener las pantallas "Mi puesto" (lista o puesto único, con sector, número,
  código y estado) y "Mi tienda" (edición, horario por día y botón abrir/cerrar).
- **FR-033**: El admin MUST tener las pantallas de sectores, plano digital, alta y edición de puesto (con cambio
  de estado) y asociación del comerciante (buscar comerciante existente por nombre o email, o crear uno nuevo).
- **FR-034**: Todas las pantallas de esta spec MUST ser usables en celulares de 360 a 412 px de ancho (diseño de
  referencia 375 px) sin desplazamiento horizontal.

### Entidades clave

- **Sector**: zona del mercado que agrupa puestos. Atributos: nombre, descripción, fecha de alta.
- **Puesto**: local físico del mercado. Atributos: código único inmutable, sector, número dentro del sector,
  estado (ACTIVO, INACTIVO, SUSPENDIDO), comerciante asociado (opcional), fechas de alta y último cambio.
- **Cambio de estado del puesto**: historial de transiciones. Atributos: puesto, estado anterior, estado
  nuevo, motivo, admin, fecha.
- **Asociación puesto–comerciante**: relación vigente o histórica entre un puesto y un usuario con rol
  comerciante. Atributos: puesto, comerciante, inicio, fin, admin que la creó y la cerró, motivo.
- **Tienda virtual**: presencia digital de un puesto (una por puesto). Atributos: puesto, nombre, descripción,
  horario semanal, abierta o cerrada, imagen (opcional), fecha de última edición.
- **Horario de atención**: siete entradas, una por día de la semana, cada una "cerrado" o un tramo de apertura
  y cierre.

## Criterios de éxito _(obligatorio)_

### Resultados medibles

- **SC-001**: El 100 % de las acciones de comerciante (consultar puesto, consultar tienda, editar tienda, abrir
  y cerrar tienda) invocadas por un comerciante sobre un puesto ajeno o inexistente responden 403 idéntico, sin
  cambios y con su intento denegado auditado, comprobado con una prueba de extremo a extremo por cada acción
  (RB-01).
- **SC-002**: El 100 % de las acciones reservadas al admin invocadas por un comerciante, cliente o repartidor
  son rechazadas con 403 y sin efecto.
- **SC-003**: Un admin registra un sector, un puesto y asocia su comerciante en menos de 3 minutos desde un
  celular de 375 px.
- **SC-004**: Un comerciante actualiza el nombre, la descripción y el horario de su tienda y la abre en menos de
  2 minutos desde un celular de 375 px.
- **SC-005**: Tras quitar o reasignar un puesto, el comerciante anterior pierde el acceso a ese puesto en su
  siguiente petición en el 100 % de los casos.
- **SC-006**: El 0 % de los estados finales tiene una tienda marcada como abierta en un puesto no ACTIVO o sin
  comerciante, incluso con cambios de estado, reasignaciones y aperturas simultáneas; y el 0 % de las tiendas
  de comerciantes con la cuenta no activa cuenta como abierta.
- **SC-007**: El 100 % de las acciones auditables de FR-029 generan su registro con todos los datos exigidos.
- **SC-008**: El plano digital con 200 puestos se muestra completo en menos de 2 segundos en un celular con
  conexión móvil.
- **SC-009**: El 100 % de las pantallas de esta spec se usan sin desplazamiento horizontal a 360, 375 y 412 px.
- **SC-010**: El 100 % de los intentos de cambiar el rol de un comerciante con puestos asociados se rechazan sin
  cambios, comprobado con una prueba de extremo a extremo (FR-016).

## Supuestos

- **Modo rápido**: las pruebas de extremo a extremo cubren solo los caminos críticos (historias 1 a 3) y RB-01
  (historia 4, una por acción de comerciante); el resto de reglas se cubre con pruebas unitarias del dominio y
  de integración de los endpoints, como exige la constitución (principio XI).
- **Patrones de la 001**: se reutilizan la verificación de rol por petición, la auditoría de solo inserción, las
  operaciones en transacción con su registro de auditoría y el formato uniforme de errores.
- **Un mercado**: la V1 gestiona un único mercado (ficha, sección 13); no hay entidad "mercado" con varios
  valores, solo sus sectores.
- **Desviación explícita respecto a la ficha: trabajadores de puesto diferidos.** La ficha maestra original
  (21-09-2026) y la descripción de esta spec incluían trabajadores de puesto con permisos limitados. Esta spec
  **no los implementa**: se aplica ADR-007 (un único comerciante por puesto en la V1) y se difieren a trabajo
  futuro, después de la V1 (alternativa B de ADR-007: colaboradores con cuenta propia). El modelo no lo impide,
  porque la asociación puesto–comerciante es una relación explícita (FR-011).
- **Estado abierta/cerrada manual**: el comerciante abre y cierra la tienda a mano; el horario es informativo.
  La apertura o cierre automático por horario puede añadirse después sin cambiar el modelo.
- **Visibilidad pública**: en esta spec el plano digital y las tiendas solo los ven el admin y su comerciante.
  La vista del cliente (marketplace, ubicación de puestos) es de la spec 005, que mostrará solo puestos
  ACTIVOS; si una tienda cerrada se muestra o no, lo decide la 005.
- **Imagen**: el campo existe y queda vacío; la subida a Storage se resuelve en la spec 003 y se reutilizará
  para la tienda.
- **Datos semilla**: se usa un script semilla nuevo, solo para el entorno local y de pruebas, con sectores,
  puestos y un comerciante asociado de ejemplo. El script de la 001 no cambia; en producción los datos de la
  demo se crean desde las pantallas del admin.
- **Cuenta suspendida**: suspender a un comerciante (spec 001) no cambia sus puestos ni sus tiendas; la
  cuenta no puede operar, sus tiendas dejan de contar como abiertas (FR-022) y el admin decide si reasigna o
  suspende el puesto.
- **Fuera de alcance**: trabajadores o colaboradores de puesto (diferidos, ver la desviación anterior), mapa gráfico, subida de imágenes (spec 003),
  productos e inventario (specs 003 y 004), vista pública del marketplace (spec 005), consulta de la auditoría
  desde el panel (spec 016), varios mercados.
