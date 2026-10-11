# Ficha Maestra de Respaldo

**Plataforma Integral Multivendedor para la Gestión Comercial y Operativa de un Mercado de Abastos**

| Campo      | Valor                                                                                                                |
| ---------- | -------------------------------------------------------------------------------------------------------------------- |
| Autor      | Dhean Jhoner Fernandez Pillman                                                                                       |
| Asignatura | Arquitectura de Software · 2026-II                                                                                   |
| Estado     | Definición funcional y arquitectónica consolidada para iniciar SDD                                                   |
| Versión    | 21 de septiembre de 2026 (transcripción a Markdown: 10 de octubre de 2026; revisión: 11 de octubre de 2026, ADR-007) |

> **Propósito.** Respaldo oficial y resumido del proyecto. Permite reconstruir alcance, reglas de negocio,
> arquitectura, módulos y decisiones principales sin redefinir el sistema.
> Las decisiones de arquitectura detalladas están en `arquitectura.md` y en `docs/arquitectura/adr/`.
>
> **Cambio de alcance (11-10-2026, ADR-007).** Se elimina el actor "Trabajador de puesto" de la V1. Cada puesto
> es gestionado por un único usuario con rol comerciante. Roles de la V1: cliente, comerciante, repartidor y
> administrador. Ver `docs/arquitectura/adr/ADR-007-eliminar-trabajador-de-puesto.md`.

---

## 1. Resumen ejecutivo

La plataforma digitaliza la gestión comercial y operativa de un mercado de abastos mediante un **marketplace
multivendedor**. Cada comerciante administra su puesto, productos, precios e inventario; el cliente compra productos
de diferentes puestos en un solo carrito; y un **repartidor verificado** acepta el pedido, recibe el pago directo
mediante Yape o Plin, realiza las compras en los distintos puestos, consolida los productos y los entrega al cliente.

> **Idea central:** un solo pedido para el cliente, múltiples puestos por detrás y un repartidor como responsable
> operativo de compra, consolidación y entrega. La plataforma coordina, registra, valida estados y mantiene la
> trazabilidad de toda la operación.

| Elemento             | Definición                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| Tipo de solución     | Marketplace web multivendedor para un mercado de abastos                                                    |
| Usuarios principales | Cliente, comerciante, repartidor y administrador                                                            |
| Canal                | Web responsive / PWA (celular, tablet o computadora)                                                        |
| Pago V1              | Pago directo al repartidor mediante QR de Yape o Plin; validación manual registrada en la plataforma        |
| IA                   | Asistente de búsqueda de productos en lenguaje natural, **sin autoridad** sobre inventario, pedidos o pagos |
| Meta del curso       | Sistema completamente funcional, desplegado, probado y utilizable en un entorno real                        |

## 2. Problema, solución y objetivos

**Problema.** En un mercado tradicional la información de productos, precios, stock, pedidos y reparto está
fragmentada por puesto. El cliente debe recorrer distintos negocios o coordinar varias compras por separado, y la
administración tiene poca visibilidad integrada de la operación.

**Solución.** Centralizar catálogo, inventario, pedidos, repartidores y seguimiento en una plataforma común,
manteniendo la independencia de cada puesto. El cliente hace un pedido multivendedor y un repartidor verificado
compra físicamente los productos y los entrega.

**Objetivos**

- Centralizar comerciantes, puestos, productos, inventario y pedidos.
- Permitir compras de varios puestos mediante un único marketplace y carrito.
- Gestionar disponibilidad y selección de repartidores verificados.
- Controlar el proceso completo desde el pago hasta la compra y entrega.
- Mantener seguridad, auditoría, trazabilidad y consistencia del inventario.
- Integrar IA de apoyo y desplegar una solución modular, escalable y probada.

## 3. Actores y responsabilidades

| Actor         | Responsabilidad                                                                                                       |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| Cliente       | Consulta el marketplace, arma el carrito, selecciona repartidor, paga, atiende incidencias y recibe el pedido         |
| Comerciante   | Único usuario que gestiona su puesto: tienda, productos, precios, inventario, promociones e información del puesto    |
| Repartidor    | Acepta solicitudes, valida el pago, compra en cada puesto, registra variaciones, consolida y entrega                  |
| Administrador | Gestiona usuarios, puestos, comerciantes, repartidores, verificaciones, parámetros, incidencias, reportes y auditoría |

### Flujo operativo de extremo a extremo

```
Cliente arma carrito multivendedor
  → crea pedido (stock reservado)
  → elige repartidor verificado disponible (reserva temporal)
  → repartidor acepta → se muestra su QR Yape/Plin
  → cliente paga y marca "ya pagué"
  → repartidor valida el pago (PAGO VALIDADO)
  → repartidor compra puesto por puesto (variaciones de peso/precio → autorización del cliente)
  → consolida → EN CAMINO
  → entrega con PIN → ENTREGADO
  → repartidor vuelve a DISPONIBLE
```

> **Regla de pago.** El QR del repartidor solo se muestra **después** de que el repartidor acepte el servicio.
> El cliente indica que realizó el pago, pero el pedido solo pasa a **PAGO VALIDADO** cuando el repartidor confirma
> que recibió el dinero en su Yape o Plin. La plataforma registra monto, fecha, hora y usuario responsable de la
> validación.

## 4. Módulos funcionales de la V1

| #   | Módulo / proceso             | Función principal                                       | Puntos clave                                                                                |
| --- | ---------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Usuarios y autenticación     | Registro, login, recuperación y perfiles                | Roles (cliente, comerciante, repartidor, admin), permisos, suspensión y registro de accesos |
| 2   | Mercado y puestos            | Organización del mercado y ubicación física             | Sectores, códigos de puesto, estado y plano digital básico                                  |
| 3   | Comerciantes                 | Administración de comerciantes y asociación con puestos | Un único comerciante por puesto; acceso aislado a la información propia                     |
| 4   | Tiendas virtuales            | Presencia digital de cada puesto                        | Nombre, descripción, imagen, horario y disponibilidad                                       |
| 5   | Productos y categorías       | Catálogo por puesto                                     | Unidad, peso o presentación; imágenes y precios                                             |
| 6   | Inventario                   | Control de existencias                                  | Stock físico, reservado y disponible; movimientos y alertas                                 |
| 7   | Marketplace                  | Catálogo general para clientes                          | Búsqueda, filtros, detalle y ubicación de puestos                                           |
| 8   | Carrito multivendedor        | Una sola compra con varios puestos                      | Subtotales por puesto, total general y validación de stock                                  |
| 9   | Pedidos                      | Gestión del ciclo del pedido                            | Código único, historial de estados y trazabilidad                                           |
| 10  | Repartidores                 | Gestión operativa de repartidores                       | Disponibilidad, vehículo, medios de pago e historial                                        |
| 11  | Verificación de repartidores | Control de identidad antes de operar                    | DNI, foto, placa, licencia, QR y aprobación administrativa                                  |
| 12  | Selección de repartidor      | Asignación segura del servicio                          | Reserva temporal y prevención de doble asignación                                           |
| 13  | Tarifa de reparto            | Costo del servicio                                      | Se muestra separado de productos y se suma al total                                         |
| 14  | Pago directo                 | Pago del cliente al repartidor                          | Yape/Plin, QR aprobado, confirmación y auditoría                                            |
| 15  | Compra por puestos           | Lista operativa para el repartidor                      | Productos agrupados por puesto y progreso de compra                                         |
| 16  | Productos por peso           | Ajuste por peso real                                    | Tolerancia y aceptación del cliente cuando corresponda                                      |
| 17  | Variaciones de precio        | Control de diferencias en el mercado                    | Precio original, precio real y autorización del cliente                                     |
| 18  | Ajustes de pago              | Regularización de diferencias                           | Monto adicional o devolución registrada                                                     |
| 19  | Consolidación                | Reunión del pedido por el repartidor                    | No inicia entrega con pendientes sin resolver                                               |
| 20  | Delivery                     | Traslado al domicilio                                   | Dirección, referencias, estado en camino y llegada                                          |
| 21  | Confirmación de entrega      | Cierre seguro de la operación                           | PIN de entrega y retorno automático del repartidor a disponible                             |
| 22  | Cancelaciones y devoluciones | Manejo de excepciones                                   | Liberación de reservas, trazabilidad y reembolsos registrados                               |
| 23  | Incidencias y reclamos       | Seguimiento de problemas                                | Producto agotado, cambio de precio, no entrega, etc.                                        |
| 24  | Promociones                  | Descuentos controlados por comerciante                  | Fechas de vigencia y aislamiento por puesto                                                 |
| 25  | Notificaciones               | Comunicación de eventos                                 | Solicitud, pago, compra, incidencia, en camino y entrega                                    |
| 26  | IA                           | Asistente de búsqueda                                   | Lenguaje natural sobre el catálogo; no altera operaciones críticas                          |
| 27  | Reportes                     | Información para toma de decisiones                     | Ventas, pedidos, inventario, productos, repartidores y entregas                             |
| 28  | Auditoría                    | Trazabilidad de acciones críticas                       | Quién, qué, cuándo y sobre qué entidad                                                      |
| 29  | Administración               | Configuración global                                    | Usuarios, roles, tarifas, tolerancias, estados e incidencias                                |

## 5. Reglas de negocio críticas

| Regla     | Definición                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| **RB-01** | Un comerciante solo puede modificar información de sus propios puestos y productos.                                      |
| **RB-02** | No se puede confirmar una cantidad superior al stock disponible.                                                         |
| **RB-03** | Las operaciones concurrentes no pueden producir sobreventa de inventario.                                                |
| **RB-04** | Un repartidor no puede ser asignado simultáneamente a pedidos incompatibles.                                             |
| **RB-05** | Solo repartidores verificados y activos pueden aparecer como disponibles.                                                |
| **RB-06** | El QR mostrado al cliente debe pertenecer a un medio de pago previamente registrado y aprobado.                          |
| **RB-07** | El cliente puede indicar que pagó, pero solo el repartidor asignado o un administrador autorizado puede validar el pago. |
| **RB-08** | El pedido no puede pasar a COMPRANDO si el pago no ha sido validado.                                                     |
| **RB-09** | El pedido no puede pasar a EN CAMINO mientras existan compras o incidencias obligatorias pendientes.                     |
| **RB-10** | La entrega se confirma mediante PIN o mecanismo equivalente.                                                             |
| **RB-11** | Al completar o cancelar correctamente el servicio, el repartidor vuelve a DISPONIBLE.                                    |
| **RB-12** | Toda operación crítica debe conservar trazabilidad en auditoría.                                                         |

## 6. Seguridad del repartidor y mitigación de fraude

- El repartidor registra nombres, DNI, fotografías del documento, fotografía de perfil y número telefónico.
- Si usa vehículo motorizado, registra tipo de vehículo, placa y licencia cuando corresponda.
- Registra sus QR de Yape y/o Plin; la administración los revisa.
- La cuenta permanece **PENDIENTE** hasta que el administrador verifique y apruebe la documentación.
- El cliente solo ve los datos necesarios para identificar al repartidor; los documentos completos permanecen restringidos.
- El administrador puede suspender preventivamente a un repartidor ante una incidencia grave.
- La plataforma mantiene historial de pedidos completados, cancelaciones, incidencias y validaciones de pago.
- Se pueden establecer límites máximos de importe por pedido para repartidores nuevos o según reglas operativas.

> **Riesgo cubierto.** Un usuario anónimo no puede registrarse y cobrar inmediatamente. El pago sigue siendo directo
> al repartidor, pero existe identidad verificada, asociación permanente con el pedido, historial, auditoría y
> capacidad de suspensión.

## 7. Estados principales

**Pedido (flujo normal)**

```
PENDIENTE → ESPERANDO_REPARTIDOR → REPARTIDOR_RESERVADO → ESPERANDO_PAGO → PAGO_VALIDADO
          → COMPRANDO → COMPRA_COMPLETADA → EN_CAMINO → ENTREGADO
```

Estados alternos: **CANCELADO** y estados de incidencia cuando corresponda.

**Repartidor (operación)**

```
DESCONECTADO / NO_DISPONIBLE → DISPONIBLE → RESERVADO → OCUPADO → EN_ENTREGA → DISPONIBLE
```

**Verificación del repartidor**

```
PENDIENTE → APROBADO | RECHAZADO        (un APROBADO puede pasar después a SUSPENDIDO)
```

## 8. Arquitectura técnica acordada (stack)

| Elemento           | Definición                                                                     |
| ------------------ | ------------------------------------------------------------------------------ |
| Frontend           | Next.js + TypeScript, responsive y preparado como PWA                          |
| Backend            | NestJS + TypeScript como núcleo de la lógica de negocio y API                  |
| Base de datos      | PostgreSQL mediante Supabase                                                   |
| Caché / colas      | Redis (Upstash) — _añadido el 09-10-2026, ver `arquitectura.md`_               |
| Archivos           | Supabase Storage o Cloudflare R2; archivos sensibles con acceso restringido    |
| Acceso público     | Dominio propio + Cloudflare para DNS, HTTPS/TLS, CDN y protección básica       |
| Pagos              | Yape / Plin directos al repartidor; sin pasarela bancaria obligatoria en la V1 |
| IA                 | Servicio externo mediante API, aislado detrás de una interfaz del backend      |
| Notificaciones     | Dentro de la plataforma; email/push pueden añadirse de forma desacoplada       |
| Observabilidad     | Logs, registro de errores y capacidad de incorporar métricas y monitoreo       |
| Despliegue inicial | Tiers gratuitos o de bajo costo durante el piloto; preparado para escalar      |

## 9. Inteligencia artificial

La IA es una capacidad complementaria del marketplace y **no forma parte del camino crítico** de pedido, inventario o pago.

- El cliente escribe consultas en lenguaje natural, p. ej.: _"Necesito ingredientes para preparar una ensalada"_.
- El backend entrega a la IA información controlada del catálogo para localizar productos reales registrados.
- La IA sugiere búsquedas o productos; el cliente siempre decide qué agregar al carrito.
- La IA **no puede** modificar precios, stock, estados de pedido, pagos ni datos administrativos.
- Si el servicio de IA falla, el marketplace sigue funcionando con búsqueda y filtros convencionales.

## 10. Requerimientos no funcionales

| Atributo          | Definición                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------- |
| Rendimiento       | Catálogo y operaciones frecuentes optimizadas; respuesta adecuada con múltiples usuarios |
| Escalabilidad     | Arquitectura modular y componentes desacoplados para crecer sin reconstruir el sistema   |
| Disponibilidad    | Los fallos de IA o notificaciones no deben detener las operaciones principales           |
| Seguridad         | HTTPS, contraseñas protegidas, roles, permisos, validación de datos y auditoría          |
| Privacidad        | DNI, licencia y documentos de repartidores con acceso restringido; nunca públicos        |
| Integridad        | Transacciones y reglas para inventario, pedidos, pagos registrados y estados             |
| Usabilidad        | Interfaz responsive, móvil primero para clientes y repartidores                          |
| Compatibilidad    | Navegadores modernos y PWA sin exigir aplicación nativa                                  |
| Mantenibilidad    | Arquitectura modular, documentación, SDD y separación de responsabilidades               |
| Observabilidad    | Logs, errores y capacidad de incorporar métricas                                         |
| Concurrencia      | Protección frente a sobreventa y doble reserva del mismo repartidor                      |
| Interoperabilidad | Interfaces para añadir mapas, pagos, mensajería, facturación u otros servicios           |
| Confiabilidad     | Evitar operaciones duplicadas y conservar estados coherentes ante reintentos o fallos    |

## 11. Metodología SDD

Desarrollo de inicio a fin con **Specification-Driven Development**, usando Spec Kit y VS Code (agente: Claude Code).

| Paso            | Definición                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| 1. Constitución | Reglas permanentes: arquitectura modular, TypeScript, seguridad, pruebas, trazabilidad y restricciones |
| 2. Specify      | Qué debe hacer cada funcionalidad y sus criterios de aceptación                                        |
| 3. Clarify      | Resolver ambigüedades antes de diseñar o programar                                                     |
| 4. Plan         | Diseño técnico, datos, endpoints, componentes y decisiones arquitectónicas                             |
| 5. Tasks        | Convertir cada especificación en tareas implementables y verificables                                  |
| 6. Analyze      | Comprobar consistencia entre especificación, plan y tareas                                             |
| 7. Implement    | Desarrollar en orden, apoyado por IA, con la especificación como fuente de verdad                      |
| 8. Test         | Pruebas unitarias, integración, E2E, concurrencia y carga según el módulo                              |
| 9. Converge     | Comparar implementación y especificación; corregir diferencias hasta cerrar la funcionalidad           |
| 10. Evidencia   | Commit, resultados de pruebas y documentación de cada bloque terminado                                 |

**Estrategia de pruebas obligatoria**

- Unitarias para reglas de negocio y servicios principales.
- Integración entre API, base de datos y módulos críticos.
- E2E del flujo registro → compra → repartidor → pago → compra física → entrega.
- Concurrencia para stock y reserva de repartidor.
- Carga con múltiples usuarios simultáneos.
- Seguridad básica: permisos y acceso a documentos sensibles.
- Prueba final sobre el entorno público antes de la sustentación.

## 12. Alcance de la V1

- Usuarios, roles y permisos.
- Comerciantes, puestos y tiendas virtuales.
- Productos, categorías e inventario.
- Marketplace, búsqueda y carrito multivendedor.
- Pedidos y seguimiento de estados.
- Registro, verificación y disponibilidad de repartidores.
- Selección y reserva temporal de repartidor.
- Pago directo por Yape/Plin con QR y validación del repartidor.
- Compra por puestos y progreso de adquisición.
- Productos por peso, variaciones de precio y ajustes de pago.
- Consolidación por el repartidor y delivery.
- Entrega con PIN.
- Cancelaciones, devoluciones, incidencias y reclamos.
- Promociones y notificaciones.
- IA de búsqueda.
- Reportes, auditoría y panel administrativo.
- Despliegue público y pruebas completas.

## 13. Fuera de alcance de la V1

- Aplicaciones móviles nativas Android/iOS.
- Balanzas electrónicas, IoT u otro hardware especializado.
- Pasarela bancaria obligatoria o procesamiento automático de pagos mediante API.
- Transferencia automática de dinero a comerciantes o repartidores.
- Facturación electrónica SUNAT.
- Contabilidad empresarial completa y planillas.
- Créditos o financiamiento.
- Seguimiento GPS en tiempo real del repartidor.
- Optimización automática de rutas mediante IA.
- Verificación automática de identidad con RENIEC u otros servicios externos.
- Expansión inicial a otros mercados o ciudades.
- Sistema avanzado de recomendaciones personalizadas con IA.
- Varios usuarios por puesto (colaboradores con cuenta propia). Trabajo futuro, ver ADR-007.

## 14. Despliegue y costos

La V1 debe ser accesible al público y demostrable desde celulares reales. Con baja demanda inicial, la
infraestructura usa planes gratuitos o de bajo costo y solo escala cuando haya métricas que lo justifiquen.

| Elemento      | Definición                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------- |
| Dominio       | Gasto previsto y asumible; dirección pública profesional                                      |
| IA            | Gasto previsto y controlado mediante presupuesto/límites de uso                               |
| Frontend      | Plan gratuito o de bajo costo compatible con Next.js/PWA                                      |
| Backend       | Plan gratuito en desarrollo/piloto; migrable a instancia de pago para disponibilidad continua |
| Base de datos | Supabase Free durante la etapa universitaria/piloto, con ruta de actualización                |
| Archivos      | Supabase Storage o R2 dentro de límites gratuitos iniciales                                   |
| Pagos         | Sin costo de pasarela en la V1: pago directo al repartidor por Yape/Plin                      |

> **Principio económico.** No se dimensiona ni paga infraestructura para cientos o miles de usuarios antes de
> necesitarla. El sistema debe ser funcional para el piloto y estar diseñado para escalar cuando la demanda lo exija.

## 15. Criterio de "proyecto funcional"

"Funcional" significa que el sistema está terminado y ejecuta correctamente sus flujos críticos **en el entorno
desplegado**, sin pantallas simuladas ni módulos pendientes:

- [ ] Registrar y autenticar usuarios reales.
- [ ] Persistir correctamente la información en la base de datos.
- [ ] Registrar comerciantes, puestos, tiendas, productos e inventario.
- [ ] Realizar una compra multivendedor desde un celular.
- [ ] Seleccionar un repartidor verificado disponible.
- [ ] Mostrar su QR y registrar la validación del pago.
- [ ] Permitir al repartidor completar la compra por puestos.
- [ ] Resolver variaciones de precio o peso.
- [ ] Iniciar delivery y confirmar entrega mediante PIN.
- [ ] Actualizar automáticamente la disponibilidad del repartidor.
- [ ] Generar auditoría, notificaciones y reportes correspondientes.
- [ ] Mantener tiempos de respuesta y estabilidad suficientes para una demostración real.
