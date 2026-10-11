# ADR-007: Eliminar el actor "Trabajador de puesto" de la V1

- **Estado:** Aceptado
- **Fecha:** 2026-10-11
- **Relacionado con:** Ficha maestra (secciones 1, 3, 4 y 13); Constitución, Principio IX; RB-01, RB-12

## Contexto

La ficha maestra del 21-09-2026 definía cinco actores, entre ellos el **trabajador de puesto**: un
usuario que "opera funciones autorizadas del puesto según permisos definidos por el comerciante o
administrador". Antes de iniciar la spec 001 (auth y roles) hay que fijar el modelo de roles y permisos.

Mantener este actor en la V1 implica:

- un modelo de permisos **delegados y configurables por puesto** (qué puede hacer cada trabajador),
  además de los permisos por rol, con su pantalla de gestión y sus pruebas de 403;
- una relación muchos a muchos entre usuarios y puestos, que complica RB-01 ("un comerciante solo
  modifica sus propios puestos y productos") y su verificación por propiedad del recurso;
- más trabajo en las specs 001 y 002, que están en el camino crítico de un plan de 30 días.

En un mercado de abastos el caso habitual es que el propio dueño del puesto gestione su tienda. El
trabajador de puesto no participa en el flujo crítico (carrito → pedido → repartidor → pago → compra →
entrega), por lo que su ausencia no impide que el sistema sea funcional.

## Decisión

- Se **elimina el actor "Trabajador de puesto"** de la V1.
- Cada puesto es gestionado por **un único usuario con rol `comerciante`**, que es el responsable de
  todas las acciones sobre ese puesto. RB-01 se mantiene sin cambios.
- **Roles finales de la V1:** `cliente`, `comerciante`, `repartidor`, `admin`.
- El soporte de **varios usuarios por puesto (colaboradores con cuenta propia)** queda fuera del alcance
  de la V1 y se registra como trabajo futuro.

## Alternativas consideradas

- **A. Eliminar el actor (elegida):** un solo usuario por puesto. Simplifica el modelo de roles, la
  propiedad del recurso (RB-01) y las pruebas de permisos. Cada acción queda atribuida a una persona
  concreta, por lo que RB-12 se cumple sin esfuerzo adicional.
- **B. Colaboradores del puesto con los mismos permisos que el comerciante:** cada colaborador tiene
  cuenta propia y se asocia al puesto con permisos idénticos a los del dueño (sin permisos granulares).
  Conserva la trazabilidad, pero exige la tabla de asociación usuario–puesto, invitación/alta y baja de
  colaboradores, y adaptar todas las comprobaciones de propiedad de RB-01. Es la evolución natural tras
  la V1 y el modelo actual no la impide.
- **C. Compartir las credenciales del comerciante:** varias personas usan la misma cuenta. No requiere
  desarrollo, pero **se descarta** porque rompe la trazabilidad de RB-12: la auditoría registraría al
  comerciante como autor de acciones hechas por otra persona, y no sería posible revocar el acceso de
  una sola persona sin cambiar la contraseña a todas.

## Consecuencias

- ✅ Modelo de roles más simple en la spec 001: cuatro roles fijos, sin permisos delegados por puesto.
- ✅ La spec 002 se reduce: mercado, sectores, puestos, comerciantes y tiendas virtuales, sin gestión de
  trabajadores.
- ✅ RB-01 y RB-12 se verifican con una relación directa puesto → comerciante y un autor único por
  acción.
- ⚠ Si en un puesto trabajan varias personas, en la V1 solo el comerciante opera la plataforma. La
  política de uso indica que las credenciales son personales y no deben compartirse (alternativa C).
- ⚠ Para añadir colaboradores más adelante (alternativa B) habrá que introducir la relación
  usuario–puesto y revisar las comprobaciones de propiedad. Para no cerrar esa puerta, la propiedad del
  puesto se modela como una relación explícita puesto → usuario, no como un atributo del rol.
- Documentos actualizados: `ficha-maestra.md`, `arquitectura.md`, `plan-30-dias.md` y
  `docs/arquitectura/README.md`.
