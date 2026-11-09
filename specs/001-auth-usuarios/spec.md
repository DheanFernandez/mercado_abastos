# Especificación de funcionalidad: Usuarios, autenticación, roles y auditoría base

**Rama**: `001-auth-usuarios`

**Creada**: 2026-10-11

**Estado**: Aprobada (2026-10-11)

**Entrada**: descripción del usuario: "Funcionalidad 001-auth-usuarios: gestión de usuarios, autenticación,
roles, permisos, suspensión y auditoría base (RB-12) de la plataforma multivendedor del mercado de abastos.
Roles: cliente, comerciante, repartidor, admin. Cada usuario tiene un rol." (descripción completa con nueve
historias, requisitos no funcionales y exclusiones en el mensaje original de `/speckit-specify`).

**Referencias**: ficha maestra (secciones 3, 4 — módulos 1, 28 y 29 —, 5 — RB-12 — y 10), ADR-007
(roles finales de la V1), constitución (principios VI, VIII, IX, XI y XII).

## Clarifications

### Session 2026-10-11

- Q: ¿Cuánto tiempo de inactividad hace expirar la sesión? → A: Admin 30 minutos; cliente, comerciante y
  repartidor 7 días.
- Q: ¿Cómo obtiene el acceso un usuario creado por el admin? → A: Enlace de activación por email, de un
  solo uso, válido 72 horas y reenviable por el admin, para que el usuario defina su contraseña.
- Q: ¿Se permite cambiar el rol de una cuenta existente y entre qué roles? → A: Solo entre comerciante,
  repartidor y admin; nunca desde ni hacia cliente.
- Q: ¿Puede el admin corregir los datos de una cuenta? → A: Nombre y teléfono de cualquier usuario; el email
  solo mientras la cuenta esté pendiente de activación (se reenvía el enlace al email nuevo). Todo auditado.
- Q: ¿El teléfono debe ser único? → A: No; puede repetirse entre cuentas.
- Q: ¿Tiene la sesión una duración máxima aunque haya actividad? → A: Sí, 30 días desde el inicio de sesión
  (configurable); al cumplirse, el usuario debe iniciar sesión de nuevo.

### Session 2026-11-07

- Q: ¿Puede un cambio de rol dejar el sistema sin admins activos, por ejemplo si los dos únicos admins se
  degradan mutuamente a la vez? → A: No. El invariante "siempre queda al menos un admin ACTIVO" de FR-026
  vale también para FR-024: quitar el rol de admin a un admin activo se rechaza si no queda otro admin
  activo, también con cambios de rol y suspensiones simultáneos. Se rechaza con `OPERACION_NO_PERMITIDA`
  y no se cambia nada.

### Session 2026-11-08

- Q: ¿Dónde se ejecuta el trabajo de la recuperación de contraseña, para que la respuesta no revele si el
  email existe y el backend siga sin estado (principio VI)? → A: En un worker BullMQ. `POST /auth/password/forgot`
  solo encola siempre un trabajo con el email normalizado, la IP y el `request_id` y responde 202; no hace ningún trabajo en la
  memoria del proceso. El worker busca la cuenta, emite el enlace, lo envía por la cola de correo y audita.
  Si el encolado falla (Redis no disponible), responde 503 a todas las peticiones por igual.

## Escenarios de usuario y pruebas _(obligatorio)_

### Historia 1 - Registro e inicio de sesión de un cliente (Prioridad: P1)

Un visitante entra a la plataforma desde su celular, se registra como cliente con su nombre, email, teléfono
y contraseña, y a partir de ese momento puede iniciar sesión con su email y contraseña. Si se equivoca de
contraseña varias veces seguidas, la cuenta se bloquea temporalmente. Los mensajes de error nunca permiten
deducir si un email está registrado.

**Por qué esta prioridad**: sin usuarios autenticados no existe ningún otro flujo (carrito, pedidos, reparto).
Es la base de todas las specs siguientes.

**Prueba independiente**: registrar una cuenta nueva desde un celular de 360 px, cerrar el navegador, volver a
entrar con email y contraseña y comprobar que se accede como cliente.

**Escenarios de aceptación**:

1. **Dado** un visitante sin cuenta, **cuando** se registra con nombre, email, teléfono y una contraseña de al
   menos 8 caracteres, **entonces** se crea una cuenta activa con rol cliente y queda con la sesión iniciada.
2. **Dado** que existe una cuenta con `Ana@Mail.com`, **cuando** un visitante intenta registrarse con
   `ana@mail.com`, **entonces** el registro se rechaza porque el email ya está en uso.
3. **Dado** un visitante, **cuando** intenta registrarse con una contraseña de 7 caracteres, un email con
   formato inválido o un teléfono inválido, **entonces** el registro se rechaza indicando el campo a corregir.
4. **Dado** un visitante, **cuando** intenta registrarse indicando un rol distinto de cliente, **entonces** la
   cuenta se crea como cliente, ignorando el rol enviado.
5. **Dado** un cliente registrado, **cuando** inicia sesión con su email (en cualquier combinación de
   mayúsculas) y su contraseña correcta, **entonces** accede a la plataforma.
6. **Dado** un intento de inicio de sesión con contraseña incorrecta o con un email no registrado,
   **cuando** se responde, **entonces** el mensaje es idéntico en ambos casos ("Email o contraseña
   incorrectos").
7. **Dado** un usuario que falla la contraseña 5 veces seguidas, **cuando** hace el sexto intento (aunque la
   contraseña sea correcta) dentro de los 15 minutos siguientes, **entonces** se rechaza indicando que debe
   esperar, y pasado ese tiempo puede volver a intentarlo.

---

### Historia 2 - Permisos por rol verificados en el servidor (Prioridad: P1)

Cada acción del sistema declara qué roles pueden ejecutarla. Si un usuario intenta una acción que su rol no
permite, aunque llame directamente al servicio sin pasar por la interfaz, recibe "acceso denegado". Ocultar
botones en la interfaz es solo una ayuda, nunca la protección.

**Por qué esta prioridad**: todas las specs posteriores (puestos, inventario, pagos) dependen de este control.
Sin él, RB-01, RB-07 y el resto de reglas por actor no se pueden garantizar.

**Prueba independiente**: con una cuenta de cliente, llamar directamente al servicio de alta de usuarios
(acción exclusiva del admin) y comprobar que responde acceso denegado y que no se crea nada.

**Escenarios de aceptación**:

1. **Dado** un usuario con rol cliente, comerciante o repartidor, **cuando** invoca directamente una acción
   reservada al admin (alta de usuarios, cambio de rol, suspensión), **entonces** recibe acceso denegado
   (403) y el sistema no cambia.
2. **Dado** un visitante sin sesión, **cuando** invoca una acción que exige sesión, **entonces** recibe "no
   autenticado" (401), distinto de "acceso denegado".
3. **Dado** un admin, **cuando** invoca una acción reservada al admin, **entonces** se ejecuta.
4. **Dado** un usuario de cualquier rol, **cuando** abre la interfaz, **entonces** solo ve las opciones que su
   rol permite.

---

### Historia 3 - Auditoría de acciones críticas (Prioridad: P1)

Cada acción crítica de esta funcionalidad deja un registro de auditoría con quién la hizo, qué acción fue,
cuándo, sobre qué entidad y desde qué dirección IP. Nadie puede modificar ni borrar esos registros.

**Por qué esta prioridad**: RB-12 es una regla crítica de la ficha maestra y la base de la trazabilidad del
resto del sistema (pagos, estados, verificación de repartidores).

**Prueba independiente**: realizar un registro, un login fallido y una suspensión, comprobar que existen los
tres registros con todos sus datos, e intentar modificar o borrar uno y comprobar que es imposible.

**Escenarios de aceptación**:

1. **Dado** cualquiera de las acciones auditables (ver FR-034), **cuando** se completa o se rechaza según
   corresponda, **entonces** existe un registro con actor, acción, fecha y hora, entidad afectada, IP de
   origen y resultado.
2. **Dado** un login fallido con un email no registrado, **cuando** se audita, **entonces** el registro guarda
   el email intentado y la IP, sin actor identificado.
3. **Dado** un registro de auditoría existente, **cuando** cualquier usuario (incluido un admin) o la propia
   aplicación intenta modificarlo o borrarlo, **entonces** la operación es imposible y el registro queda
   intacto.
4. **Dado** cualquier registro de auditoría, **cuando** se inspecciona, **entonces** no contiene contraseñas,
   enlaces de recuperación ni ningún otro secreto.

---

### Historia 4 - Cierre y expiración de la sesión (Prioridad: P1)

El usuario puede cerrar sesión cuando quiera. Si deja de usar la plataforma, la sesión expira sola tras un
tiempo de inactividad; mientras la usa, la sesión se renueva sin pedirle que vuelva a iniciar sesión.

**Por qué esta prioridad**: protege cuentas en celulares compartidos y es condición para que la suspensión y la
recuperación de contraseña puedan cerrar sesiones.

**Prueba independiente**: iniciar sesión, cerrar sesión y comprobar que la sesión cerrada ya no da acceso;
luego dejar una sesión inactiva más del tiempo límite y comprobar que se pide iniciar sesión otra vez.

**Escenarios de aceptación**:

1. **Dado** un usuario con sesión iniciada, **cuando** cierra sesión, **entonces** esa sesión deja de dar
   acceso de inmediato, incluso si alguien conserva una copia de sus credenciales de sesión.
2. **Dado** un usuario que no realiza ninguna acción durante más del tiempo de inactividad (FR-015),
   **cuando** vuelve a intentar una acción, **entonces** se le pide iniciar sesión de nuevo.
3. **Dado** un usuario que sigue usando la plataforma de forma continua, **cuando** se alcanza el tiempo de
   inactividad contado desde el inicio de sesión, **entonces** la sesión sigue activa sin interrupción.
4. **Dado** un usuario con sesión en dos dispositivos, **cuando** cierra sesión en uno, **entonces** la sesión
   del otro dispositivo sigue activa.

---

### Historia 5 - Alta de usuarios por el admin y admin inicial (Prioridad: P2)

El admin crea las cuentas de comerciantes, repartidores y otros admins. El primer admin no se crea desde la
web, sino con un script de datos semilla al preparar el entorno.

**Por qué esta prioridad**: los comerciantes (spec 002) y los repartidores (spec 007) solo pueden existir si el
admin los da de alta, pero el flujo del cliente (P1) se puede probar sin esto.

**Prueba independiente**: ejecutar el script semilla en un entorno vacío, entrar como ese admin, crear un
comerciante y comprobar que el comerciante puede acceder con el rol correcto.

**Escenarios de aceptación**:

1. **Dado** un entorno sin usuarios, **cuando** se ejecuta el script semilla con los datos del admin,
   **entonces** existe un admin activo que puede iniciar sesión.
2. **Dado** que el admin semilla ya existe, **cuando** se vuelve a ejecutar el script, **entonces** no se crea
   un duplicado ni se cambia su contraseña.
3. **Dado** un admin, **cuando** crea un usuario con nombre, email, teléfono y rol comerciante, repartidor o
   admin, **entonces** la cuenta se crea con ese rol en estado pendiente de activación y se envía al email un
   enlace de activación; el admin nunca conoce ni fija la contraseña.
4. **Dado** un admin, **cuando** intenta crear un usuario con rol cliente o con un email ya registrado,
   **entonces** la operación se rechaza.
5. **Dado** que no existe ninguna pantalla pública, **cuando** un visitante busca cómo crear un admin desde la
   web, **entonces** no existe forma de hacerlo.
6. **Dado** un usuario creado por el admin, **cuando** abre el enlace de activación antes de 72 horas y
   define una contraseña válida, **entonces** la cuenta pasa a activa, el enlace deja de servir y queda con la
   sesión iniciada.
7. **Dado** un enlace de activación usado o caducado, **cuando** se intenta usar, **entonces** se rechaza; el
   admin puede reenviar un enlace nuevo mientras la cuenta siga pendiente, y el anterior deja de servir.
8. **Dado** un admin, **cuando** cambia el rol de un usuario entre comerciante, repartidor y admin (FR-024),
   **entonces** el cambio se aplica, se cierran las sesiones de ese usuario y se audita con el rol anterior y
   el nuevo.
9. **Dado** un admin, **cuando** intenta cambiar el rol de un cliente, o asignar el rol cliente a otro
   usuario, **entonces** la operación se rechaza.
10. **Dado** una cuenta pendiente de activación creada con un email mal escrito, **cuando** el admin corrige
    el email, **entonces** el enlace anterior deja de servir, se envía uno nuevo al email corregido y el email
    anterior queda libre.
11. **Dado** una cuenta activa o suspendida, **cuando** el admin intenta cambiar su email, **entonces** la
    operación se rechaza; sí puede corregir su nombre y teléfono.
12. **Dado** que solo hay dos admins activos, **cuando** cada uno cambia a la vez el rol del otro a
    comerciante o repartidor, **entonces** solo se aplica uno de los dos cambios y el sistema sigue teniendo
    un admin activo (FR-024).

---

### Historia 6 - Suspensión y reactivación de cuentas (Prioridad: P2)

El admin puede suspender una cuenta indicando un motivo, por ejemplo ante una incidencia grave con un
repartidor. La cuenta suspendida no puede iniciar sesión y sus sesiones abiertas dejan de funcionar al
instante. El admin puede reactivarla, también con motivo. Un admin no puede suspenderse a sí mismo.

**Por qué esta prioridad**: es el mecanismo de mitigación de fraude de la sección 6 de la ficha maestra, pero
solo es imprescindible cuando existan repartidores operando.

**Prueba independiente**: con un repartidor con sesión abierta, suspenderlo desde la cuenta admin y comprobar
que su siguiente acción es rechazada y que no puede volver a iniciar sesión; reactivarlo y comprobar que
vuelve a entrar.

**Escenarios de aceptación**:

1. **Dado** un usuario activo con sesión abierta, **cuando** el admin lo suspende con un motivo, **entonces**
   la siguiente acción de ese usuario se rechaza, sin esperar a que la sesión expire.
2. **Dado** un usuario suspendido, **cuando** intenta iniciar sesión con la contraseña correcta, **entonces**
   se rechaza indicando que la cuenta está suspendida.
3. **Dado** un admin, **cuando** intenta suspender o reactivar sin indicar motivo, **entonces** la operación
   se rechaza.
4. **Dado** un admin, **cuando** intenta suspender su propia cuenta, **entonces** la operación se rechaza.
5. **Dado** un usuario suspendido, **cuando** el admin lo reactiva con un motivo, **entonces** puede volver a
   iniciar sesión con su contraseña de siempre.

---

### Historia 7 - Recuperación de contraseña (Prioridad: P2)

Un usuario que olvidó su contraseña pide un enlace de recuperación con su email. El enlace sirve una sola vez
y expira a los 30 minutos. La respuesta en pantalla es la misma exista o no el email. Al establecer la nueva
contraseña se cierran todas las sesiones abiertas de esa cuenta.

**Por qué esta prioridad**: evita que un olvido bloquee definitivamente al usuario, pero el sistema es usable
sin ella durante las primeras pruebas.

**Prueba independiente**: pedir la recuperación para un email registrado y para uno no registrado, comprobar
que la respuesta es idéntica, usar el enlace recibido para cambiar la contraseña y comprobar que la sesión
abierta en otro dispositivo se cerró y que el enlace no se puede reutilizar.

**Escenarios de aceptación**:

1. **Dado** cualquier email, registrado o no, **cuando** se solicita la recuperación, **entonces** la respuesta
   es la misma ("Si el email está registrado, recibirás un enlace") y tarda un tiempo similar.
2. **Dado** un email registrado de una cuenta activa, **cuando** se solicita la recuperación, **entonces** se
   envía a ese email un enlace válido durante 30 minutos.
3. **Dado** un enlace válido, **cuando** el usuario establece una contraseña nueva de al menos 8 caracteres,
   **entonces** la contraseña cambia, el enlace deja de servir y todas las sesiones abiertas de la cuenta se
   cierran.
4. **Dado** un enlace ya usado o con más de 30 minutos, **cuando** se intenta usar, **entonces** se rechaza
   y se ofrece pedir uno nuevo.
5. **Dado** que el usuario pide dos enlaces seguidos, **cuando** usa el primero, **entonces** se rechaza:
   solo el último enlace emitido es válido.
6. **Dado** una cuenta suspendida, **cuando** se solicita la recuperación, **entonces** la respuesta es la
   misma que para cualquier email, pero no se envía enlace.

---

### Historia 8 - Perfil y cambio de contraseña (Prioridad: P3)

El usuario ve sus datos, edita su nombre y teléfono, y cambia su contraseña indicando la actual.

**Por qué esta prioridad**: mejora la experiencia, pero no bloquea ningún flujo crítico.

**Prueba independiente**: editar nombre y teléfono, recargar y comprobar que se conservan; cambiar la
contraseña y comprobar que la anterior ya no sirve.

**Escenarios de aceptación**:

1. **Dado** un usuario con sesión, **cuando** abre su perfil, **entonces** ve su nombre, email, teléfono y rol.
2. **Dado** un usuario, **cuando** guarda un nombre y un teléfono válidos, **entonces** los cambios se
   conservan.
3. **Dado** un usuario, **cuando** intenta cambiar su email o su rol desde el perfil, **entonces** la
   petición se rechaza como dato no válido y no cambia nada.
4. **Dado** un usuario, **cuando** cambia la contraseña indicando la actual correcta y una nueva válida,
   **entonces** la contraseña cambia, su sesión actual sigue activa y las demás sesiones se cierran.
5. **Dado** un usuario, **cuando** indica una contraseña actual incorrecta, **entonces** el cambio se rechaza
   y cuenta como intento fallido a efectos del bloqueo temporal.

---

### Casos límite

- **Email con espacios o mayúsculas**: se ignoran espacios al inicio y al final y se compara sin distinguir
  mayúsculas, tanto en registro como en login y recuperación.
- **Registro simultáneo con el mismo email**: dos registros a la vez con el mismo email (o variantes en
  mayúsculas) producen exactamente una cuenta; el otro se rechaza como email en uso.
- **Bloqueo temporal de un email no registrado**: los intentos fallidos contra un email inexistente se
  tratan igual que contra uno existente, para no revelar cuáles existen.
- **Bloqueo y recuperación**: restablecer la contraseña con un enlace válido levanta el bloqueo temporal.
- **Bloqueo y suspensión**: si una cuenta está suspendida, el mensaje de suspensión solo se muestra cuando la
  contraseña es correcta; con contraseña incorrecta se responde como cualquier fallo.
- **Usuario suspendido con enlace de recuperación pendiente**: el enlace deja de servir al suspenderse la
  cuenta.
- **Cuenta pendiente de activación**: no puede iniciar sesión (responde como cualquier fallo de credenciales,
  y sus intentos fallidos cuentan para el bloqueo temporal igual que los de cualquier otro email) y la solicitud de recuperación responde igual que siempre pero no envía enlace; el acceso se obtiene solo con
  el enlace de activación.
- **Último admin**: ningún admin puede suspenderse a sí mismo y un admin sí puede suspender a otro admin.
  Si dos admins se suspenden mutuamente a la vez, solo se aplica una de las dos suspensiones: el sistema
  nunca se queda sin un admin activo (FR-026).
- **Cambio de rol de un admin a sí mismo**: un admin no puede cambiar su propio rol.
- **Degradar al último admin activo**: quitar el rol de admin a un admin activo se rechaza si no queda
  ningún otro admin activo. Si dos admins se degradan mutuamente a la vez, o uno suspende al otro mientras
  este lo degrada, solo se aplica una de las dos operaciones (FR-024, FR-026).
- **Servicio de correo caído**: la solicitud de recuperación responde igual al usuario (202) y el alta de
  usuario se completa igualmente; el fallo de envío se reintenta con espera creciente (en la recuperación,
  el worker reintenta el trabajo entero), no bloquea al resto del sistema y el admin puede reenviar el
  enlace de activación.
- **Contraseña muy larga o con caracteres especiales**: se aceptan hasta 128 caracteres, incluidos espacios,
  tildes y emojis.
- **Reintento del mismo registro** (doble toque en el celular): no crea dos cuentas.
- **Redis no disponible**: el límite por IP se desactiva temporalmente y una sesión revocada puede seguir
  válida hasta 60 segundos; el bloqueo por intentos fallidos sigue funcionando con la tabla de auditoría.
  La solicitud de recuperación (FR-017) no puede encolarse: responde **503 `SERVICIO_NO_DISPONIBLE`**,
  igual para cualquier email (no revela si la cuenta existe), y el error se registra sin el email; el
  usuario puede volver a pedir el enlace cuando Redis se recupere.

## Requisitos _(obligatorio)_

### Requisitos funcionales

**Roles y cuentas**

- **FR-001**: El sistema MUST manejar exactamente cuatro roles: cliente, comerciante, repartidor y admin. Cada
  usuario tiene uno y solo un rol.
- **FR-002**: El sistema MUST manejar tres estados de cuenta: pendiente de activación, activa y suspendida.
  El bloqueo temporal por intentos fallidos no es un estado de cuenta.
- **FR-003**: El email MUST ser único en todo el sistema sin distinguir mayúsculas ni espacios al inicio y al
  final, y se usa como identificador de inicio de sesión. El teléfono no es único: varias cuentas pueden
  compartir el mismo número.

**Registro**

- **FR-004**: Un visitante MUST poder registrarse indicando nombre, email, teléfono y contraseña; la cuenta se
  crea siempre con rol cliente y estado activa.
- **FR-005**: El sistema MUST validar: nombre de 2 a 100 caracteres; email con formato válido; teléfono
  móvil peruano de 9 dígitos que empieza por 9; contraseña de 8 a 128 caracteres.
- **FR-006**: El registro MUST ignorar cualquier rol enviado por el visitante.
- **FR-007**: Tras un registro correcto el usuario MUST quedar con la sesión iniciada.

**Inicio de sesión y bloqueo**

- **FR-008**: El usuario MUST poder iniciar sesión con email y contraseña.
- **FR-009**: Los fallos por email no registrado y por contraseña incorrecta MUST producir el mismo mensaje y
  un tiempo de respuesta similar.
- **FR-010**: Tras 5 intentos fallidos seguidos sobre un mismo email, el sistema MUST rechazar todo intento de
  inicio de sesión de ese email durante 15 minutos, aunque la contraseña sea correcta. Un inicio de sesión
  correcto reinicia el contador.
- **FR-011**: El sistema MUST limitar la frecuencia de peticiones de registro, inicio de sesión, renovación y
  cierre de sesión, recuperación y activación por dirección IP, para frenar ataques automatizados contra
  muchos emails. Los límites se configuran sin cambiar el código y tienen en cuenta que muchos celulares
  comparten IP pública.
- **FR-012**: Una cuenta suspendida MUST NOT poder iniciar sesión.

**Sesión**

- **FR-013**: El usuario MUST poder cerrar su sesión actual; desde ese momento esa sesión no da acceso.
- **FR-014**: Un usuario MUST poder tener sesiones simultáneas en varios dispositivos, cada una independiente.
- **FR-015**: Una sesión MUST expirar tras un tiempo sin actividad del usuario que depende de su rol: 30
  minutos para admin y 7 días para cliente, comerciante y repartidor. Mientras el usuario esté activo, la
  sesión MUST renovarse automáticamente sin pedirle credenciales. Además, toda sesión MUST tener una duración
  máxima absoluta de 30 días desde el inicio de sesión: al cumplirse, el usuario debe iniciar sesión de nuevo
  aunque haya tenido actividad. Los tres valores se configuran sin cambiar el código.
- **FR-016**: El sistema MUST poder invalidar al instante todas las sesiones de una cuenta (suspensión,
  restablecimiento de contraseña, cambio de contraseña, cambio de rol); la siguiente acción con una sesión
  invalidada se rechaza como no autenticada. Única excepción: si Redis no está disponible en el momento de la
  invalidación, la sesión puede seguir válida hasta 60 segundos (ver "Redis no disponible" en Casos límite).

**Recuperación de contraseña**

- **FR-017**: El usuario MUST poder solicitar un enlace de recuperación indicando su email; la respuesta
  visible MUST ser la misma exista o no el email y esté o no suspendida la cuenta, y tardar lo mismo. Para
  ello la solicitud MUST encolar siempre un trabajo (BullMQ) con el email normalizado, la IP y el `request_id` de la petición (sin secretos), y MUST
  responder 202 sin hacer ningún otro trabajo en el proceso (principio VI). Si el trabajo no puede
  encolarse (Redis no disponible), MUST responder 503 `SERVICIO_NO_DISPONIBLE` a todas las peticiones por
  igual (ver "Redis no disponible" en Casos límite). El límite por IP de FR-011 se aplica antes de encolar.
- **FR-018**: Solo para cuentas activas existentes, el sistema MUST enviar al email un enlace de un solo uso
  que expira a los 30 minutos. Emitir un enlace nuevo invalida los anteriores de esa cuenta. El trabajo
  encolado lo procesa un worker, que busca la cuenta, emite el enlace, lo envía por la cola de correo y
  audita `RECUPERACION_SOLICITADA`; si la cuenta no existe o no está activa, termina sin efectos visibles.
  Los fallos se reintentan con espera creciente, y el trabajo MUST NOT contener el enlace ni su token.
- **FR-019**: Al restablecer la contraseña con un enlace válido, el sistema MUST cambiar la contraseña,
  invalidar el enlace, cerrar todas las sesiones de la cuenta y levantar el bloqueo temporal.
- **FR-020**: Los enlaces de recuperación y de activación MUST NOT guardarse de forma que permitan
  reutilizarlos si se filtran los datos almacenados.

**Administración de usuarios**

- **FR-021**: El admin MUST poder crear usuarios con rol comerciante, repartidor o admin indicando nombre,
  email y teléfono. La cuenta se crea en estado pendiente de activación y el sistema MUST enviar al email un
  enlace de activación de un solo uso, válido durante 72 horas, con el que el usuario define su contraseña; al
  hacerlo la cuenta pasa a activa. El admin MUST NOT conocer ni fijar la contraseña de otro usuario.
- **FR-021a**: Mientras la cuenta siga pendiente de activación, el admin MUST poder reenviar el enlace de
  activación; emitir un enlace nuevo invalida los anteriores. Una cuenta pendiente MUST NOT poder iniciar
  sesión.
- **FR-022**: El admin MUST NOT poder crear usuarios con rol cliente; los clientes solo se registran por sí
  mismos.
- **FR-023**: El primer admin MUST crearse con un script de datos semilla que lee sus datos de la
  configuración del entorno; el script es idempotente y no existe ninguna vía web para crear el primer admin.
- **FR-024**: El admin MUST poder cambiar el rol de un usuario existente solo entre comerciante, repartidor y
  admin; MUST NOT poder cambiar un rol desde o hacia cliente. Un admin MUST NOT poder cambiar su propio rol.
  Al cambiar el rol se cierran todas las sesiones del usuario (FR-016). Igual que en FR-026, un cambio de
  rol MUST NOT dejar el sistema sin ningún admin activo, tampoco con cambios de rol o suspensiones
  simultáneos. Las specs posteriores pueden añadir condiciones previas (por ejemplo, un comerciante con
  puestos asignados en la spec 002).
- **FR-025**: El admin MUST poder listar y buscar usuarios por nombre, email, rol y estado, para localizar la
  cuenta a suspender, reactivar o cambiar de rol.
- **FR-025a**: El admin MUST poder corregir el nombre y el teléfono de cualquier usuario, con las
  validaciones de FR-005. El email solo MUST poder corregirse mientras la cuenta esté pendiente de activación;
  al hacerlo se invalidan los enlaces de activación anteriores y se envía uno nuevo al email corregido, que
  debe cumplir la unicidad de FR-003. El email de una cuenta activa o suspendida MUST NOT poder cambiarse.
- **FR-026**: El admin MUST poder suspender y reactivar cuentas indicando obligatoriamente un motivo (de 5 a
  500 caracteres). Un admin MUST NOT poder suspenderse a sí mismo. Una suspensión MUST NOT dejar el
  sistema sin ningún admin activo, tampoco con suspensiones o cambios de rol simultáneos (FR-024).
- **FR-027**: Al suspender una cuenta, el sistema MUST invalidar todas sus sesiones y sus enlaces de
  recuperación o activación pendientes.

**Perfil**

- **FR-028**: El usuario MUST poder ver su nombre, email, teléfono y rol, y editar su nombre y teléfono con
  las mismas validaciones del registro. El email y el rol no se editan desde el perfil.
- **FR-029**: El usuario MUST poder cambiar su contraseña indicando la actual; al hacerlo se mantiene su sesión
  actual y se cierran las demás. Una contraseña actual incorrecta cuenta para el bloqueo de FR-010.

**Permisos**

- **FR-030**: Toda acción del sistema MUST declarar los roles que pueden ejecutarla y verificarse en el
  servidor en cada petición. Una petición sin sesión válida recibe "no autenticado" (401); una con sesión
  válida pero rol no permitido recibe "acceso denegado" (403) y no produce ningún cambio.
- **FR-031**: Las acciones de esta funcionalidad se permiten así: registro, inicio de sesión, recuperación y
  activación de cuenta con enlace, a visitantes; cierre de sesión, perfil y cambio de contraseña, a cualquier
  usuario autenticado; alta, listado, corrección de datos, reenvío del enlace de activación, cambio de rol,
  suspensión y reactivación de usuarios, solo al admin.
- **FR-032**: Las acciones denegadas por permiso MUST registrarse en auditoría como intento denegado.
- **FR-033**: La interfaz MUST mostrar a cada usuario solo las opciones de su rol, como ayuda de usabilidad;
  esto no sustituye a FR-030.

**Auditoría (RB-12)**

- **FR-034**: El sistema MUST registrar en auditoría: registro, inicio de sesión correcto, inicio de sesión
  fallido (incluido el rechazo por bloqueo o suspensión), cierre de sesión, solicitud de recuperación, uso del
  enlace de recuperación, cambio de contraseña, alta de usuario, envío y reenvío del enlace de activación,
  activación de cuenta, corrección de datos por el admin, cambio de rol, suspensión, reactivación y acceso
  denegado.
- **FR-035**: Cada registro MUST guardar: actor (usuario que actúa, o vacío si es un visitante), acción, fecha
  y hora, tipo e identificador de la entidad afectada, dirección IP de origen, resultado (correcto o
  rechazado) y detalles relevantes (por ejemplo, motivo de suspensión, rol anterior y nuevo, valores anterior
  y nuevo de los datos corregidos, email intentado en un login fallido). `RECUPERACION_SOLICITADA` la escribe
  el worker con la IP y el `request_id` de la petición, que viajan en el trabajo (FR-017).
- **FR-036**: Los registros de auditoría MUST ser de solo inserción: ningún usuario, ni siquiera un admin, ni
  la propia aplicación puede modificarlos ni borrarlos.
- **FR-037**: Los registros de auditoría MUST NOT contener contraseñas, enlaces de recuperación o activación
  ni credenciales de sesión.
- **FR-038**: Si una acción auditable se completa, su registro de auditoría MUST quedar guardado; no puede
  existir una acción crítica completada sin su registro. El envío de un enlace de activación se audita
  después de confirmar la acción, porque registra si el correo quedó encolado (research R6 y R7).

**Seguridad y usabilidad**

- **FR-039**: Las contraseñas MUST almacenarse solo como hash con un algoritmo seguro para contraseñas; nunca
  en texto plano ni con cifrado reversible, y nunca se muestran ni se registran.
- **FR-040**: Las pantallas de registro, inicio de sesión, recuperación (solicitud y restablecimiento),
  activación de cuenta y perfil MUST ser usables en celulares de 360 a 412 px de ancho sin desplazamiento
  horizontal.
- **FR-041**: Los mensajes de error de validación MUST indicar el campo afectado en español y sin detalles
  técnicos.
- **FR-042**: Para poder recorrer los flujos con enlace (activación, recuperación) en local, el sistema MUST
  guardar cada correo completo (destinatario, asunto y cuerpo, con su enlace) como un archivo de texto
  `apps/api/.correos/<fecha>-<tipo>.txt` (siempre en esa carpeta, sea cual sea el directorio desde el que se
  arranque la API), **solo** con `EMAIL_PROVIDER=console` y `NODE_ENV` definido literalmente como
  `development` en el entorno del proceso; si `NODE_ENV` falta (aunque la configuración lo trate como
  `development` por defecto) o tiene otro valor, MUST NOT escribirse ningún archivo de correo. La carpeta no se versiona. El
  registro de la API sigue redactando los secretos (FR-037): el enlace solo se lee en este buzón.

### Entidades clave

- **Usuario**: persona con acceso a la plataforma. Atributos: nombre, email (único sin distinguir
  mayúsculas), teléfono, rol, estado (pendiente de activación, activa o suspendida), hash de la contraseña
  (vacío hasta la activación), fecha de alta, quién la creó (él mismo, el admin o el script semilla).
- **Sesión**: acceso abierto de un usuario en un dispositivo. Atributos: usuario, inicio, última actividad,
  expiración, si fue cerrada o invalidada y por qué.
- **Intento de inicio de sesión fallido**: contador de fallos seguidos por email y momento hasta el que está
  bloqueado.
- **Enlace de un solo uso**: autorización para definir la contraseña. Atributos: usuario, tipo (recuperación,
  expira a los 30 minutos; activación, expira a las 72 horas), emisión, expiración, uso.
- **Suspensión**: historial de suspensiones y reactivaciones de una cuenta. Atributos: usuario, acción
  (suspender o reactivar), motivo, admin que la realizó, fecha.
- **Registro de auditoría**: evidencia inmutable de una acción crítica. Atributos: actor, acción, fecha y
  hora, entidad afectada, IP, resultado, detalles.

## Criterios de éxito _(obligatorio)_

### Resultados medibles

- **SC-001**: Un visitante completa su registro desde un celular de 360 px en menos de 2 minutos.
- **SC-002**: Un usuario registrado inicia sesión en menos de 30 segundos desde que abre la pantalla.
- **SC-003**: El 100 % de las acciones reservadas a un rol, invocadas directamente por un usuario de otro rol,
  son rechazadas con acceso denegado y sin efecto, comprobado con una prueba por cada combinación de acción y
  rol no permitido.
- **SC-004**: El 100 % de las acciones auditables de FR-034 generan su registro con todos los datos de FR-035,
  y el 0 % de los intentos de modificar o borrar registros tienen éxito.
- **SC-005**: Tras suspender una cuenta, su siguiente acción es rechazada en el 100 % de los casos, sin
  esperar a la expiración de la sesión (salvo la excepción de FR-016 con Redis no disponible).
- **SC-006**: Las respuestas de login fallido y de solicitud de recuperación son idénticas para emails
  registrados y no registrados; un observador no puede distinguirlas por el contenido, y tardan lo mismo: la
  mediana de los tiempos de respuesta de cada caso (30 muestras por caso tras descartar 3 de calentamiento)
  difiere menos del 30 % entre ambos (criterio de research R4). Vale para el login fallido y para la
  solicitud de recuperación.
- **SC-007**: Un usuario que olvidó su contraseña recupera el acceso en menos de 5 minutos desde que pide el
  enlace (con el correo entregado).
- **SC-008**: Ninguna contraseña aparece en texto plano en los datos almacenados, registros de auditoría ni
  registros de errores.
- **SC-009**: Con 50 usuarios iniciando sesión a la vez, cada uno completa el inicio de sesión en menos de 2
  segundos, medido en la instancia del servidor usada para el piloto.
- **SC-010**: El 100 % de las pantallas de esta funcionalidad se usan sin desplazamiento horizontal a 360 y a
  412 px de ancho.

## Supuestos

- **Rol de repartidor**: en esta spec las cuentas de repartidor las crea el admin (historia 5). Si el
  repartidor podrá autorregistrarse y quedar pendiente de verificación se decidirá en la spec 007 junto con la
  documentación y el QR; el modelo de esta spec no debe impedirlo.
- **Un usuario, un rol**: una persona que necesite dos roles (por ejemplo, comerciante y cliente) usa dos
  cuentas con emails distintos.
- **Verificación de email**: no se exige confirmar el email al registrarse en la V1; la recuperación por email
  sirve como validación indirecta. Puede añadirse después sin romper el modelo.
- **Registro y emails en uso**: el registro sí informa que un email ya está en uso (no hay forma razonable de
  evitarlo sin verificación de email); la protección contra la enumeración en registro se basa en el límite
  de peticiones por IP (FR-011).
- **Parámetros de bloqueo**: 5 intentos fallidos seguidos y 15 minutos de bloqueo, valores habituales. Se
  configuran sin cambiar el código.
- **Teléfono**: formato móvil de Perú (9 dígitos que empiezan por 9). No se verifica por SMS ni es único; si
  los repartidores necesitan un teléfono único, se decide en la spec 007.
- **Correo**: existe un servicio de envío de correo (en desarrollo local, un buzón de archivos, FR-042); si falla, no bloquea el resto del sistema (constitución,
  principio X).
- **Hora**: todas las fechas de auditoría se guardan con zona horaria y se muestran en hora de Lima.
- **Retención de auditoría**: los registros se conservan durante toda la V1, sin borrado.
- **Consulta de auditoría**: esta spec solo registra; la consulta desde el panel admin es de la spec 016.
- **Fuera de alcance**: verificación de repartidores (spec 007), gestión de puestos y asociación
  comerciante–puesto (spec 002), consulta de auditoría (spec 016), inicio de sesión con Google o redes
  sociales, doble factor, cambio de email y borrado de cuentas por el usuario.
