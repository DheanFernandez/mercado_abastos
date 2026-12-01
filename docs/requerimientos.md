# Requerimientos de AyacuchoMarket

Resumen del problema, los actores y los requerimientos, condensado de `specs/*/spec.md`. Cada requerimiento cita su spec
y su identificador (`FR-nnn`); el detalle, los criterios de aceptación y los casos límite están en la spec.

## 1. Problema

En un mercado de abastos cada puesto vende por su cuenta: para comprar frutas, abarrotes y verduras, el cliente tiene que
recorrer varios puestos, y los comerciantes no tienen presencia digital ni forma de recibir pedidos sin atender
físicamente. Los pedidos por mensaje al comerciante se pierden, el stock se descuadra (se vende lo que ya no hay) y nadie
garantiza el cobro ni la entrega.

**Solución:** una plataforma web multivendedor. El cliente compra a varios puestos con **un solo carrito** y paga el
pedido completo una sola vez a la plataforma con Mercado Pago (sandbox en V1). Un **repartidor** compra en cada puesto
(pagando fuera del sistema con Yape/Plin o efectivo) y entrega el pedido al cliente, que valida la entrega con un PIN.
Reglas de negocio y alcance: [`00-ficha-maestra/ficha-maestra.md`](00-ficha-maestra/ficha-maestra.md); decisión de pago:
[ADR-009](arquitectura/adr/ADR-009-pasarela-mercado-pago.md).

## 2. Actores

| Actor             | Rol en el sistema | Qué hace                                                                                                         |
| ----------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| Visitante         | sin sesión        | Explora tiendas, busca productos y ve el detalle; se registra como cliente                                       |
| **Cliente**       | `CLIENTE`         | Arma el carrito, confirma el pedido, paga con Mercado Pago, sigue y cancela sus pedidos, dicta el PIN al recibir |
| **Comerciante**   | `COMERCIANTE`     | Gestiona su(s) puesto(s): tienda, productos, stock, imágenes; acepta, rechaza y marca `LISTO` sus subpedidos     |
| **Repartidor**    | `REPARTIDOR`      | Toma pedidos pagados, recoge en cada puesto (`RECOGIDO`) y entrega con PIN (`ENTREGADO`)                         |
| **Administrador** | `ADMIN`           | Crea usuarios, sectores, puestos y categorías; supervisa pedidos, reembolsos y el resumen; ve el dashboard       |
| Sistemas externos | —                 | Mercado Pago (cobro, webhook, reembolsos), Brevo (correo), Gemini (asistente de compras)                         |

El actor «trabajador de puesto» se eliminó de la V1 ([ADR-007](arquitectura/adr/ADR-007-eliminar-trabajador-de-puesto.md)).

## 3. Mapa de specs

El proyecto se desarrolló con Spec Kit (SDD). Algunas specs se fusionaron durante el desarrollo, por eso la numeración
tiene saltos.

| Spec                                             | Tema                                                       | Notas                                            |
| ------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------ |
| [001](../specs/001-auth-usuarios/spec.md)        | Usuarios, autenticación, roles y auditoría base            | 44 FR, 10 SC                                     |
| [002](../specs/002-mercado-puestos/spec.md)      | Mercado, sectores, puestos, comerciantes y tiendas         | 34 FR, 10 SC                                     |
| [003](../specs/003-productos-inventario/spec.md) | Categorías, productos, imágenes y stock                    | Fusiona las antiguas 003 y 004. 30 FR, 10 SC     |
| [005](../specs/005-marketplace-pedidos/spec.md)  | Marketplace público, carrito multivendedor y pedidos       | Fusiona las antiguas 005 y 006. 27 FR, 9 SC      |
| [008](../specs/008-pago-mercadopago/spec.md)     | Pago único con Mercado Pago, envío, expiración, reembolsos | 23 FR, 8 SC                                      |
| [009](../specs/009-repartidor-entrega/spec.md)   | Repartidor, recojo con liquidación y entrega con PIN       | Fusiona las antiguas 007, 009 y 011. 17 FR, 7 SC |
| [010](../specs/010-dashboard-ia/spec.md)         | Dashboard del admin y asistente de compras con IA          | Spec breve, sin migraciones (PR #21)             |

## 4. Requerimientos funcionales

### Cuentas, sesiones y permisos — spec 001

- Cuatro roles y tres estados de cuenta (pendiente, activa, suspendida); email único (FR-001 a FR-003).
- Registro de clientes con validación en español; el rol enviado por el visitante se ignora (FR-004 a FR-007).
- Inicio de sesión con mensaje idéntico para email inexistente y contraseña incorrecta; bloqueo tras 5 fallos seguidos y
  límite de peticiones por IP (FR-008 a FR-011).
- Sesiones simultáneas, expiración por inactividad según rol (30 min admin, 7 días el resto), cierre de sesión e
  invalidación inmediata al suspender (FR-012 a FR-016).
- Recuperación de contraseña con enlace de un solo uso que no se guarda en claro (FR-017 a FR-020).
- El admin crea comerciantes, repartidores y admins con enlace de activación; cambia roles; lista y busca usuarios;
  suspende y reactiva con motivo; el primer admin sale de un script semilla (FR-021 a FR-027).
- Perfil y cambio de contraseña (FR-028, FR-029).
- Permisos verificados siempre en el servidor, intentos denegados auditados (FR-030 a FR-033).
- Auditoría de solo inserción, sin secretos, en la misma transacción que la acción (FR-034 a FR-038); contraseñas solo
  con hash seguro (FR-039).

### Mercado, puestos y tiendas — spec 002

- Sectores y puestos con código único e inmutable; estados `ACTIVO`/`INACTIVO`/`SUSPENDIDO` con transiciones validadas en
  el dominio; los puestos no se eliminan (FR-001 a FR-010).
- Un comerciante por puesto (un comerciante puede tener varios puestos); asociación, reasignación concurrente segura e
  historial (FR-011 a FR-017).
- Una tienda virtual por puesto con descripción, horario semanal e imagen; solo se abre si el puesto está activo y tiene
  comerciante (FR-018 a FR-024).
- **RB-01:** el comerciante solo ve y modifica sus puestos; un puesto ajeno responde 404, igual que uno inexistente
  (FR-025, FR-026).

### Productos, imágenes e inventario — spec 003

- Categorías globales gestionadas por el admin (FR-001 a FR-003).
- Productos por puesto con venta por unidad o por kilo, presentación, precio en céntimos y estado (FR-004 a FR-010).
- Stock con tres decimales y ajuste manual con motivo, serializado ante concurrencia y auditado (FR-011 a FR-014).
- Hasta 3 imágenes por producto y una por tienda, con subida por URL firmada y compresión a WebP en el cliente
  (FR-015 a FR-021).
- Aislamiento entre comerciantes en cada operación (FR-022 a FR-024).

### Marketplace, carrito y pedidos — spec 005

- Exploración pública sin sesión: tiendas, tienda con productos, búsqueda global y detalle (FR-001 a FR-006).
- Carrito en el dispositivo, agrupado por puesto, con cantidades válidas por unidad o por kilo (FR-007, FR-008, FR-027).
- Pedido solo para clientes; el servidor ignora los precios recibidos y recalcula (FR-009, FR-010).
- Estructura pedido → un subpedido por puesto → ítems; descuento de stock **atómico, todo o nada** (sin sobreventa) y
  respuesta `409 STOCK_INSUFICIENTE` (FR-011 a FR-015).
- Confirmación idempotente con clave por intento (FR-026).
- Máquina de estados del subpedido con devolución única de stock al cancelar o rechazar; estado del pedido derivado
  (FR-016 a FR-019).
- «Mis pedidos» del cliente, bandeja del comerciante y listado de solo lectura para el admin (FR-020 a FR-022).
- Módulo de inventario con movimientos auditables (FR-023, FR-024).

### Pago con Mercado Pago — spec 008

- El pedido nace con stock reservado y pago `PENDIENTE_PAGO`; total y envío calculados en el servidor; **una sola
  preferencia** por pedido (FR-001 a FR-003).
- Comisión de plataforma y monto de liquidación por subpedido (FR-004).
- Estados de pago (`PENDIENTE_PAGO`, `PAGADO`, `RECHAZADO_PAGO`, `EXPIRADO`, `REEMBOLSADO_PARCIAL`, `REEMBOLSADO`)
  (FR-005).
- Webhook con firma, respuesta rápida e idempotencia; el pago se confirma consultando al proveedor; los pagos duplicados
  se reembolsan solos (FR-006 a FR-010).
- Expiración a los 30 minutos con devolución de stock (FR-011).
- El comerciante solo ve y trabaja pedidos pagados; puede pasar directo de `PENDIENTE` a `LISTO` (FR-012, FR-013).
- Reembolsos automáticos al rechazar o cancelar, con reintento manual del admin cuando fallan (FR-014 a FR-016).
- Límites de peticiones, errores uniformes, validación de configuración al arrancar y pantallas de pago y resultado
  (FR-017 a FR-020); cancelación de pedidos no pagados (FR-022).
- Toda transición de pago y reembolso queda auditada (FR-021).

### Repartidor y entrega — spec 009

- Lista de pedidos pagados disponibles; «tomar» atómico (solo un repartidor lo obtiene) con tope de 3 pedidos activos
  (FR-001 a FR-003).
- «Mis entregas» con código y sector de cada puesto y los productos a comprar (FR-004).
- Estado `RECOGIDO`: solo lo marca el repartidor, no admite rechazo ni cancelación, y registra la **liquidación** del
  puesto (FR-005, FR-006, FR-008).
- `ENTREGADO` es exclusivo del repartidor y exige el **PIN de 4 dígitos** del cliente y todos los subpedidos recogidos
  (FR-007, FR-009, FR-010).
- Ganancia del repartidor = envío de sus pedidos entregados (FR-011).
- Resumen del admin con filtro de fechas (cobrado, reembolsado, pagado a puestos, ganancia por repartidor, atascados);
  liberar asignación y desbloquear entrega (FR-012, FR-013).
- Aislamiento: un repartidor solo accede a pedidos disponibles o propios; lo demás responde 404 (FR-014); acciones
  auditadas y transiciones como funciones SQL con `FOR UPDATE` (FR-015, FR-016); menú propio del repartidor (FR-017).

### Dashboard y asistente de IA — spec 010

- `GET /admin/dashboard` (solo admin, solo lectura): ventas por día, pedidos por estado, top 5 productos, top 5 puestos
  por monto liquidado y ganancia de repartidores.
- `POST /ai/asistente` (solo clientes, 10 por minuto): Gemini propone productos del catálogo; la API descarta ids
  inventados y productos sin stock; sin clave de Gemini responde 503 y la web oculta el botón.

## 5. Requerimientos no funcionales

| Categoría                  | Requerimiento                                                                                                                                                               | Spec / referencia                                                         |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Seguridad                  | Contraseñas con argon2id; sesiones revocables con refresh rotativo; bloqueo por intentos; límites de peticiones por IP y por usuario; secretos solo en variables de entorno | 001 (FR-009 a FR-011, FR-039); ADR-008                                    |
| Autorización               | Permisos verificados en el servidor; recurso ajeno = 404 idéntico al inexistente (RB-01)                                                                                    | 001 (FR-030), 002 (FR-026), 003 (FR-022), 009 (FR-014)                    |
| Integridad / concurrencia  | Sin sobreventa de stock (RB-03); transiciones críticas atómicas con `FOR UPDATE`; idempotencia en pedidos, webhooks y reembolsos                                            | 005 (FR-012, FR-026), 008 (FR-008), 009 (FR-016)                          |
| Auditoría                  | Bitácora de solo inserción de las acciones críticas, escrita en la misma transacción                                                                                        | 001 (FR-034 a FR-038)                                                     |
| Fuente de verdad           | PostgreSQL es la fuente de verdad; Redis solo acelera (el sistema es correcto sin él)                                                                                       | ADR-003; constitución                                                     |
| Rendimiento                | Catálogo con `p(95) < 500 ms` y errores `< 1 %` bajo 100 usuarios virtuales (umbrales de k6); caché cache-aside de 60 s                                                     | [`tests/load/README.md`](../tests/load/README.md), [`cache.md`](cache.md) |
| Escalabilidad              | API sin estado, escalable horizontalmente; esquema con índices y pooler de conexiones                                                                                       | [`escalabilidad.md`](escalabilidad.md)                                    |
| Usabilidad / responsive    | Pantallas usables de 360 a 412 px; compra en pocos toques; estados de carga y error en español                                                                              | 002 (FR-034), 003 (FR-029), 005 (FR-006, SC-001)                          |
| Disponibilidad y operación | `GET /health` y `/health/ready` (PostgreSQL + Redis); validación de configuración al arrancar; despliegue automático solo si CI pasa                                        | 008 (FR-019); [`cicd.md`](cicd.md)                                        |
| Mantenibilidad             | Monolito modular con arquitectura limpia; `domain/` sin dependencias de infraestructura (prueba automática); TypeScript estricto; esquema solo por migraciones versionadas  | ADR-002, ADR-006                                                          |
| Calidad                    | Pruebas unitarias, de integración y e2e; las reglas de negocio llevan su id (`RB-nn`) en el nombre de la prueba                                                             | Constitución; [`RESUMEN-PARA-INFORME.md`](RESUMEN-PARA-INFORME.md)        |
| Portabilidad de datos      | Cambios de esquema aditivos, sin borrar datos existentes                                                                                                                    | 003 (FR-028), 005 (FR-025)                                                |

## 6. Fuera de alcance de la V1

- Cobro con dinero real (solo sandbox) y pago por Yape/Plin dentro del sistema: el repartidor paga a los puestos fuera de
  la plataforma.
- Reparto de dinero automático a comerciantes y repartidores (split): la liquidación es un registro interno.
- Notificaciones en tiempo real (WebSocket), módulos de incidencias y reclamos, verificación documental de repartidores.
