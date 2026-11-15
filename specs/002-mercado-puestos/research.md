# Research: Mercado, puestos, comerciantes y tiendas virtuales

**Spec**: [spec.md](spec.md) | **Fecha**: 2026-11-11

No quedan puntos "NEEDS CLARIFICATION". Cada sección fija una decisión de diseño y reutiliza lo que ya
dejó resuelto la spec 001 (`specs/001-auth-usuarios/research.md`, en adelante "001-Rn").

## R1. Módulo `market` y sus tablas

- **Decisión:** módulo nuevo `apps/api/src/modules/market/` (ya previsto en la constitución, principio II)
  con capas `domain/application/infrastructure/presentation`. Es dueño de cinco tablas: `sectors`,
  `stalls`, `stall_status_log`, `stall_assignments` y `stores` ([data-model.md](data-model.md)).
- **Por qué:** la constitución lista `market` como módulo de la V1; sectores, puestos, asociación y tienda
  forman un solo contexto de negocio (la ficha los separa en módulos funcionales 2, 3 y 4, pero comparten
  las mismas invariantes: tienda abierta ⇔ puesto ACTIVO con comerciante).
- **Alternativas:** un módulo `stores` aparte. Se descarta: el cierre automático de la tienda (FR-007,
  FR-014) obligaría a una transacción entre módulos en cada cambio de estado.

## R2. Relación con `auth` sin dependencias circulares

`market` necesita de `auth` (rol y estado del comerciante, nombre y email para el plano) y `auth` necesita
de `market` para FR-016 (no cambiar el rol de un comerciante con puestos). Un import en ambos sentidos
crearía un ciclo, que la constitución prohíbe.

- **Decisión:**
  - `auth` exporta un servicio público **`DirectorioUsuarios`** (application) con dos operaciones:
    - `bloquearParaAsociar(usuarioId, tx)`: bloquea la fila del usuario (`FOR UPDATE`, el mismo bloqueo
      que usan el cambio de rol y la suspensión, 001-R11b) y devuelve `{ id, rol, estado }` o `null`.
    - `resumenes(ids)`: devuelve `{ id, nombre, email, estado }` de varios usuarios en una consulta.
  - `auth` exporta además un **`RegistroRestriccionesRol`**: una lista de comprobaciones
    `(usuarioId, rolNuevo, tx) => Promise<ReglaIncumplida | null>` que otros módulos registran al arrancar
    (`onModuleInit`). `CambiarRolUseCase` las ejecuta dentro de su transacción, después de bloquear la fila
    del usuario y antes de cambiar el rol.
  - `market` importa `AuthModule` y registra la comprobación "tiene puestos asociados" (FR-016). `auth` no
    importa nada de `market`.
- **Por qué:** inversión de dependencias. El sentido es único (`market → auth`) y `auth` no conoce las
  reglas de los demás módulos. Las specs 007 (repartidor con pedidos en curso) podrán añadir su
  comprobación de la misma forma.
- **Alternativas:** eventos de dominio (asíncronos, no sirven para rechazar en la misma transacción); que
  `market` lea `users` directamente (prohibido por el principio II).

## R3. Clave foránea de `stalls.merchant_id` hacia `users`

- **Decisión:** `stalls.merchant_id` y `stall_assignments.merchant_id` tienen FK a `users(id)` con
  `ON DELETE RESTRICT`. `market` nunca lee ni escribe `users`: la FK es solo una red de seguridad del
  esquema (principio IV) y los usuarios no se borran en la V1 (spec 001).
- **Alternativas:** sin FK, como `audit_log`. Se descarta: el registro de auditoría debe sobrevivir a
  cualquier cambio en `users`, pero un puesto apuntando a un usuario inexistente es un dato corrupto.

## R4. Comprobación de pertenencia (RB-01)

- **Decisión:**
  - Las rutas del comerciante están separadas de las del admin: `/me/stalls/...` (rol `COMERCIANTE`)
    frente a `/stalls/...` y `/sectors/...` (rol `ADMIN`). El `RolesGuard` de la 001 da el 403 por rol.
  - Cada caso de uso del comerciante busca el puesto **filtrando por el comerciante en la misma consulta**
    (`WHERE id = :puesto AND merchant_id = :usuario`). Si no hay fila —puesto ajeno o inexistente— lanza
    `ErrorDominio('ACCESO_DENEGADO')`. Las escrituras hacen esa consulta con `FOR UPDATE` dentro de la
    transacción, de modo que una reasignación simultánea se serializa con la edición (caso límite de la
    spec: la edición se aplica antes o recibe 403 después).
  - El servicio de aplicación `AccesoPuestos.exigirPropio(...)` concentra esta comprobación; ningún caso de
    uso del comerciante accede al puesto de otra forma. Una prueba de arquitectura lo verifica (R11).
  - El 403 se audita **fuera de la transacción** (no hay nada que revertir, 001-R6) como `ACCESO_DENEGADO`
    con `entidadTipo: 'PUESTO'`, `entidadId` = id pedido, y `detalles: { metodo, ruta, causa: 'PUESTO_AJENO' }`.
    El esquema de detalles de `ACCESO_DENEGADO` pasa a ser una unión de la variante por rol (001) y esta.
  - Respuesta idéntica para ajeno e inexistente: mismo `code`, `message` y sin `details`. Un id que no es UUID recibe también el mismo 403 (decisión de la implementación, fase 6: más estricto que un 400 y tampoco revela nada).
  - En las rutas con cuerpo (`PUT …/store`, `PUT …/store/open`) el `ZodValidationPipe` corre antes que la comprobación de pertenencia: un cuerpo inválido da 400 `VALIDACION` aunque el puesto sea ajeno. Aprobado (2026-11-13): la respuesta depende solo del cuerpo, no del puesto, así que no revela nada; no se audita como `ACCESO_DENEGADO`.
  - Para el admin, un puesto inexistente responde 404 `NO_ENCONTRADO`.
- **Por qué:** filtrar en la consulta evita la ventana "comprobar y luego leer" y hace imposible devolver
  datos ajenos por error. Separar las rutas hace que cada controlador tenga un solo rol.
- **Alternativas:** un guard genérico de propiedad por parámetro de ruta. Se descarta: no puede compartir
  la transacción ni el `FOR UPDATE` del caso de uso.

## R5. Invariantes del puesto y la tienda bajo concurrencia

Invariantes: un puesto ACTIVO tiene comerciante (FR-006); una tienda marcada como abierta pertenece a un
puesto ACTIVO con comerciante (FR-022); como mucho una asociación vigente por puesto (FR-011).

- **Decisión:**
  - **Bloqueo de la fila del puesto:** toda operación que cambie el estado, el comerciante o la apertura de
    la tienda, y toda edición de la tienda, empieza con `SELECT … FROM stalls WHERE id = … FOR UPDATE` en
    su transacción. Así se serializan cambio de estado, reasignación, apertura y edición del mismo puesto.
  - **Orden de bloqueos:** cuando una operación necesita también al usuario (asociar o reasignar), bloquea
    primero la fila del usuario (`DirectorioUsuarios.bloquearParaAsociar`) y después la del puesto. El
    cambio de rol bloquea el bloqueo común y la fila del usuario (001-R11b) y solo lee puestos. No hay
    orden inverso posible, así que no hay interbloqueos.
  - **Red de seguridad en la BD:**
    - `CHECK (status <> 'ACTIVO' OR merchant_id IS NOT NULL)` en `stalls`.
    - Índice único parcial `stall_assignments(stall_id) WHERE ended_at IS NULL`.
    - La tienda abierta depende de otra tabla, así que no cabe en un `CHECK`; se garantiza con el bloqueo
      anterior y una prueba de concurrencia (SC-006). Ver riesgos del plan.
  - **FR-016 frente a asociación simultánea:** ambas bloquean la fila del usuario. Si el cambio de rol va
    primero, la asociación ve después un usuario que ya no es comerciante y se rechaza; si la asociación va
    primero, el cambio de rol ve el puesto asociado y se rechaza.
  - **Edición de la tienda (FR-023):** sustitución completa en un único `UPDATE` que escribe a la vez
    nombre, descripción y horario. PostgreSQL aplica cada sentencia de forma atómica y la fila queda
    bloqueada hasta el commit, así que dos ediciones simultáneas no pueden mezclar campos: la segunda espera
    al bloqueo de la fila del puesto y sustituye la tienda entera (gana la última). Por eso no se añade una
    prueba de concurrencia específica para FR-023: la garantía viene de la forma de la escritura (una sola
    sentencia con todos los campos), y las pruebas de integración comprueban que la edición guarda los tres
    campos juntos. No se usa control de versión optimista: el único editor es el comerciante del puesto.
- **Alternativas:** guardar la tienda en la misma tabla `stalls` para poder poner un `CHECK` sobre la
  apertura. Se descarta por claridad del modelo (la tienda crecerá con la imagen y en la 005) y porque el
  bloqueo ya serializa todos los caminos de escritura del mismo módulo.

## R6. "Cuenta como abierta" (FR-022)

- **Decisión:** se calcula al leer, nunca se guarda: `abiertaEfectiva = stores.is_open AND stalls.status =
'ACTIVO' AND estado de la cuenta del comerciante = 'ACTIVA'`. El estado de la cuenta viene de
  `DirectorioUsuarios.resumenes(ids)` (una consulta por petición, para todos los puestos de la página). Si
  la tienda está marcada como abierta pero la cuenta no está activa, el plano muestra
  `motivoCerrada: 'COMERCIANTE_SUSPENDIDO'`.
- **Por qué:** la suspensión de la 001 no debe tocar datos de `market` (decisión del usuario); calcularlo
  hace que la reactivación devuelva la tienda sin ninguna escritura.
- **Para la spec 005:** el marketplace necesitará filtrar por tiendas abiertas en una sola consulta. Se
  resolverá en la 005 (por ejemplo, con una vista de lectura expuesta por `auth`); esta spec no lo
  anticipa.

## R7. Normalización y unicidad

| Dato             | Normalización        | Restricción en BD                                                  | Error al chocar     |
| ---------------- | -------------------- | ------------------------------------------------------------------ | ------------------- |
| Nombre de sector | recorte de espacios  | `UNIQUE (lower(name))`, longitud 2–50                              | 409 `NOMBRE_EN_USO` |
| Código de puesto | recorte + mayúsculas | `UNIQUE (code)`, `CHECK code ~ '^[A-Z0-9-]{2,12}$'`                | 409 `CODIGO_EN_USO` |
| Número de puesto | recorte + mayúsculas | `UNIQUE (sector_id, number)`, `CHECK number ~ '^[A-Z0-9-]{1,10}$'` | 409 `NUMERO_EN_USO` |

- La validación previa (zod) da los mensajes de campo; la restricción `UNIQUE` resuelve las carreras y su
  violación se traduce al código de la tabla en `database/errores.ts` (ya existe para `EMAIL_EN_USO`).
- **Códigos de error:** se añaden `NOMBRE_EN_USO`, `CODIGO_EN_USO` y `NUMERO_EN_USO` (409). Las reglas
  incumplidas usan el `OPERACION_NO_PERMITIDA` (409) existente con `details.regla`:
  `PUESTO_SIN_COMERCIANTE`, `PUESTO_CON_COMERCIANTE`, `MISMO_COMERCIANTE`, `USUARIO_NO_COMERCIANTE`,
  `COMERCIANTE_SUSPENDIDO`, `SECTOR_CON_PUESTOS`, `PUESTO_NO_ACTIVO`, `PUESTO_SUSPENDIDO`,
  `COMERCIANTE_CON_PUESTOS`. Las transiciones de estado no válidas usan `TRANSICION_INVALIDA` (409).
- La asociación simultánea (FR-015) cae en `PUESTO_CON_COMERCIANTE`: la segunda operación ve, tras el
  bloqueo, el puesto ya asociado.

## R8. Máquina de estados del puesto

- **Decisión:** `market/domain/estado-puesto.ts` define la función pura
  `validarTransicion({ actual, nuevo, tieneComerciante, motivo })`, que aplica FR-006 y devuelve los
  efectos (`cerrarTienda: boolean`). Tabla:

  | Desde \ Hacia | ACTIVO                                 | INACTIVO                         | SUSPENDIDO                          |
  | ------------- | -------------------------------------- | -------------------------------- | ----------------------------------- |
  | ACTIVO        | ✗ (igual)                              | ✓ motivo opcional, cierra tienda | ✓ motivo obligatorio, cierra tienda |
  | INACTIVO      | ✓ solo con comerciante                 | ✗ (igual)                        | ✓ motivo obligatorio                |
  | SUSPENDIDO    | ✓ motivo obligatorio y con comerciante | ✓ motivo obligatorio             | ✗ (igual)                           |

- Desasociar un puesto ACTIVO usa la misma función (ACTIVO → INACTIVO) y registra su propio
  `PUESTO_ESTADO_CAMBIADO` con `causa: 'DESASOCIACION'`.
- Reasignar no cambia el estado del puesto, pero cierra la tienda (`TIENDA_CERRADA` con
  `causa: 'REASIGNACION'`) en la misma transacción (decisión del usuario, spec FR-014).
- Cada transición se guarda en `stall_status_log` y se audita (principio VIII).

## R9. Horario de atención

- **Decisión:** columna `stores.hours` de tipo `jsonb` con siete entradas en orden
  `LUNES … DOMINGO`: `{ day, closed: true }` o `{ day, closed: false, opensAt: 'HH:MM', closesAt: 'HH:MM' }`,
  con `opensAt < closesAt`. Hora local de Lima, sin zona (es un horario de pared, no un instante). El esquema
  zod vive en `@mercado/shared` y la BD comprueba `jsonb_array_length(hours) = 7`. Horario inicial: los siete
  días cerrados.
- **Alternativas:** una tabla `store_hours` con siete filas. Se descarta: se lee y se escribe siempre
  entero, y el `jsonb` evita siete escrituras por edición.

## R10. Auditoría

- **Decisión:** se añaden acciones al catálogo `AccionAuditoria` de `@mercado/shared`, con su esquema
  estricto de detalles en `audit/domain/detalles-por-accion.ts`:

  | Acción                              | `entidadTipo` | Detalles                                                                                                    |
  | ----------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------- |
  | `SECTOR_CREADO`                     | `SECTOR`      | `{ nombre }`                                                                                                |
  | `SECTOR_EDITADO`                    | `SECTOR`      | `{ cambios: { name?, description? } }` (antes/después)                                                      |
  | `SECTOR_ELIMINADO`                  | `SECTOR`      | `{ nombre }`                                                                                                |
  | `PUESTO_CREADO`                     | `PUESTO`      | `{ codigo, sectorId, numero }`                                                                              |
  | `PUESTO_EDITADO`                    | `PUESTO`      | `{ cambios: { sectorId?, number? } }`                                                                       |
  | `PUESTO_ESTADO_CAMBIADO`            | `PUESTO`      | `{ estadoAnterior, estadoNuevo, motivo?, causa: 'ADMIN' \| 'DESASOCIACION' }`                               |
  | `COMERCIANTE_ASOCIADO`              | `PUESTO`      | `{ comercianteId }`                                                                                         |
  | `COMERCIANTE_REASIGNADO`            | `PUESTO`      | `{ comercianteAnteriorId, comercianteNuevoId, motivo }`                                                     |
  | `COMERCIANTE_DESASOCIADO`           | `PUESTO`      | `{ comercianteAnteriorId, motivo }`                                                                         |
  | `TIENDA_EDITADA`                    | `PUESTO`      | `{ cambios: { name?, description?, hours? } }`                                                              |
  | `TIENDA_ABIERTA` / `TIENDA_CERRADA` | `PUESTO`      | `{ causa: 'COMERCIANTE' \| 'PUESTO_INACTIVO' \| 'PUESTO_SUSPENDIDO' \| 'DESASOCIACION' \| 'REASIGNACION' }` |

- La migración reemplaza el `CHECK audit_log_action_valida` (lo genera Drizzle desde el catálogo).
- Todo registro de una acción completada se escribe con la `tx` del caso de uso (FR-030, 001-R6); los
  cierres automáticos se auditan en la misma transacción que el cambio que los provoca.
- `TIENDA_EDITADA` guarda solo los campos que cambian; si el horario cambia, guarda el horario anterior y
  el nuevo completos.

## R11. Pruebas (modo rápido)

- **Unitarias (Vitest, sin BD):** máquina de estados del puesto (FR-006), horario (FR-020), política de
  asociación (rol, estado, mismo comerciante), cálculo de `abiertaEfectiva` (FR-022), normalización de
  código y número, esquemas de detalles de auditoría nuevos. Nombres con `FR-xxx`/`RB-01`.
- **Integración/e2e de API (Vitest + Supertest, PostgreSQL y Redis reales, como la 001):**
  - Caminos críticos: H1 (sector → puesto → plano → estado), H2 (asociar, reasignar, quitar), H3 (tienda).
  - **`rb01-aislamiento.e2e-spec.ts`:** para cada una de las 4 operaciones con id de `/me/stalls/{id}…`
    (más el listado `/me/stalls`, que no debe incluir puestos ajenos) y cada caso
    (puesto ajeno, puesto inexistente, puesto quitado al comerciante) comprueba el 403 con cuerpo
    idéntico, que nada cambió y el registro `ACCESO_DENEGADO`. Nombres `"RB-01 …"` (SC-001).
  - Matriz de permisos de la 001 (`test/permisos/matriz.ts`) ampliada con las rutas nuevas (SC-002).
  - FR-016: cambio de rol de un comerciante con puestos rechazado (SC-010).
  - Concurrencia: dos asociaciones al mismo puesto (FR-015); apertura de tienda contra suspensión o
    desasociación del puesto, repetida N veces (SC-006); cambio de rol contra asociación (FR-016).
  - `rutas-declaradas.e2e-spec.ts` pasa a leer todos los `specs/*/contracts/openapi.yaml`.
- **Playwright (perfil móvil 375 px):** solo dos caminos críticos: admin crea sector y puesto y asocia un
  comerciante; comerciante edita la tienda y la abre. Sin desplazamiento horizontal a 360, 375 y 412 px
  (SC-009).
- **Arquitectura:** una prueba comprueba que `market/domain` no importa NestJS, Drizzle ni Redis, y que los
  casos de uso del comerciante solo obtienen puestos a través de `AccesoPuestos`. La 001 no tiene esta
  prueba; se añade aquí, con una comprobación estática de imports que cubre los `domain/` de todos los
  módulos.

## R12. Frontend

- Se lee `apps/web/AGENTS.md` y la guía de Next.js 16 de `node_modules/next/dist/docs/` antes de tocar la web
  (CLAUDE.md).
- Rutas nuevas, con los componentes y el cliente de API de la 001:
  - Admin, grupo `(admin)`: `/admin/sectores`, `/admin/puestos` (plano con filtros por sector y estado),
    `/admin/puestos/nuevo`, `/admin/puestos/[id]` (datos, estado con motivo, asociación del comerciante e
    historial).
  - Comerciante, grupo nuevo `(comerciante)` con su layout por rol: `/mi-puesto` (lista, o redirección si
    solo hay uno) y `/mi-puesto/[id]` (tienda: datos, horario por día y botón abrir/cerrar).
- La búsqueda de comerciantes en la asociación usa el `GET /users?role=COMERCIANTE&q=` de la 001; "crear
  comerciante nuevo" reutiliza el `POST /users` de la 001 y luego asocia (FR-013: si la asociación falla, la
  cuenta queda creada y se avisa al admin). No hacen falta endpoints nuevos en `auth`.
- `NavRol` añade "Puestos" y "Sectores" para el admin y "Mi puesto" para el comerciante.
- **Imagen de la tienda (aprobado el 2026-11-14):** la 002 no muestra imagen ni marcador genérico; el
  campo (`stores.image_path`, `imageUrl` en la API) queda vacío. La subida, la imagen y el marcador llegan
  con la Spec 003, que reutiliza su subida a Storage (ver `docs/pendientes-003.md`).

## R13. Datos semilla

- **Decisión:** script `apps/api/src/scripts/seed-mercado-local.ts` (solo entorno local y de pruebas, con
  la misma protección que `seed-admin-local.ts`, ejecutado con `pnpm dev:seed-market`): 10 sectores con 20
  puestos cada uno (200, el tamaño de SC-008) y 5 comerciantes activados con una contraseña local conocida;
  el primero asociado a dos puestos, y uno con un puesto SUSPENDIDO y otro con uno INACTIVO para probar a
  mano FR-021 y RB-01. Pasa por los casos de uso (reglas y auditoría) y es idempotente. Credenciales en
  `docs/despliegue.md` §0. _(Ampliado el 2026-11-13 a petición del usuario; antes: 3 sectores, 6 puestos y
  un comerciante asociado a dos.)_ En producción los datos de la demo se crean desde las pantallas del admin, así
  que no hace falta ningún script ni cambio manual (principio IV).
