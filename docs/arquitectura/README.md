# Arquitectura

**Estilo:** monolito modular con arquitectura limpia, backend sin estado y preparado para escalar
horizontalmente. PostgreSQL es la fuente de verdad; Redis solo acelera.

Documentos relacionados:

- Reglas no negociables: [constitución](../../.specify/memory/constitution.md)
- Versión acordada con el docente: [arquitectura.md](../00-ficha-maestra/arquitectura.md)
- Decisiones justificadas: [adr/](adr/)

## 1. Diagrama

![Diagrama de arquitectura](diagrama-arquitectura.png)

Versión en Mermaid (equivalente):

```mermaid
flowchart TB
    C["Clientes (PWA)<br/>Next.js en Vercel"] --> CF["Cloudflare<br/>DNS · HTTPS · CDN"]
    CF --> API
    subgraph API["Backend NestJS · sin estado · N instancias (Render)"]
        REST["API REST /api/v1<br/>Módulos limpios"]
        WS["WebSocket<br/>Estados en tiempo real"]
    end
    API --> PG[("PostgreSQL (Supabase)<br/>Fuente de verdad")]
    API --> RD[("Redis (Upstash)<br/>Caché y colas")]
    API --> ST["Storage (Supabase)<br/>Docs privados"]
    API --> WK["Workers (BullMQ)<br/>Notificaciones e IA"]
    WK --> RD
    WK --> IA["Proveedor de IA<br/>(adaptador)"]
```

## 2. Capas del sistema

| Capa          | Tecnología                              | Responsabilidad                                                 |
| ------------- | --------------------------------------- | --------------------------------------------------------------- |
| Cliente       | Next.js 16 + Tailwind, PWA (Vercel)     | Interfaz móvil primero. Nunca escribe directo en la BD          |
| Borde         | Cloudflare                              | DNS, HTTPS/TLS, CDN de estáticos, protección básica             |
| API           | NestJS 12, TypeScript estricto (Render) | Única puerta de las reglas de negocio: REST + WebSocket         |
| Datos         | PostgreSQL (Supabase)                   | Fuente de verdad: transacciones, restricciones, auditoría       |
| Acelerador    | Redis (Upstash)                         | Caché, reservas con expiración, colas, rate limiting, pub/sub   |
| Archivos      | Supabase Storage                        | Imágenes públicas; documentos de repartidores en bucket privado |
| Segundo plano | BullMQ sobre Redis                      | Notificaciones, IA, expiración de reservas                      |
| Compartido    | `packages/shared`                       | Tipos, enums de estados y esquemas de validación                |

## 3. Módulos del backend

| Módulo          | Contexto                                                             | Reglas principales  |
| --------------- | -------------------------------------------------------------------- | ------------------- |
| `auth`          | Usuarios, login, JWT, roles, permisos, suspensión                    | RB-12               |
| `market`        | Mercado, sectores, puestos, comerciantes (uno por puesto), tiendas   | RB-01               |
| `catalog`       | Productos, categorías, precios, imágenes, promociones                | RB-01               |
| `inventory`     | Stock físico/reservado/disponible, movimientos, alertas              | RB-02, RB-03        |
| `orders`        | Carrito, pedidos, máquina de estados, historial                      | RB-02, RB-08        |
| `couriers`      | Repartidores, verificación, documentos, QR, disponibilidad, reservas | RB-04, RB-05, RB-06 |
| `payments`      | Aviso de pago, validación, ajustes                                   | RB-07, RB-08        |
| `delivery`      | Compra por puestos, consolidación, delivery, PIN                     | RB-09, RB-10, RB-11 |
| `incidents`     | Cancelaciones, devoluciones, incidencias, reclamos                   | RB-11               |
| `notifications` | Notificaciones in-app y WebSocket                                    | —                   |
| `ai`            | Asistente de búsqueda (adaptador del proveedor)                      | —                   |
| `reports`       | Reportes y panel administrativo                                      | —                   |
| `audit`         | Registro de acciones críticas                                        | RB-12               |

**Reglas entre módulos:** un módulo nunca lee ni escribe tablas de otro; usa su servicio público o un
evento. Las dependencias son explícitas (imports de NestJS) y sin ciclos.

### Arquitectura limpia dentro de cada módulo

```
apps/api/src/modules/<modulo>/
├── domain/          # Entidades, value objects, reglas RB, máquinas de estado. Sin NestJS ni BD.
├── application/     # Casos de uso (CrearPedido, ValidarPago). Orquesta dominio + puertos.
├── infrastructure/  # Repositorios PostgreSQL, adaptadores Redis, Storage, IA. Implementa puertos.
└── presentation/    # Controladores REST, gateways WebSocket, DTOs, validación de entrada.
```

Las dependencias apuntan hacia adentro (presentation → application → domain). `infrastructure`
implementa las interfaces (puertos) definidas en `application`/`domain`. Las reglas RB se prueban en
`domain` con Vitest, sin base de datos.

## 4. Flujo de una petición: crear pedido

```mermaid
sequenceDiagram
    participant C as Cliente (PWA)
    participant P as presentation
    participant A as application/CrearPedido
    participant D as domain
    participant I as infrastructure
    participant PG as PostgreSQL
    participant Q as BullMQ / WebSocket
    C->>P: POST /api/v1/orders (JWT + Idempotency-Key)
    P->>P: Valida DTO; guard verifica rol CLIENTE
    P->>A: ejecutar(comando)
    A->>I: ¿Idempotency-Key ya usada?
    A->>PG: BEGIN
    A->>D: Calcula subtotales por puesto y estado inicial
    loop por cada producto
        I->>PG: UPDATE atómico de inventario (disponible >= cantidad)
    end
    Note over I,PG: 0 filas afectadas → ROLLBACK y error de stock insuficiente
    I->>PG: INSERT pedido (código UNIQUE) + auditoría
    A->>PG: COMMIT
    A->>Q: Encola notificación y emite evento
    P-->>C: 201 Created, pedido en PENDIENTE
```

1. El cliente envía `POST /api/v1/orders` con su JWT y una `Idempotency-Key`.
2. `presentation` valida el DTO; el guard verifica el rol CLIENTE.
3. `application/CrearPedido` comprueba la idempotencia y abre una transacción.
4. `domain` calcula los subtotales por puesto y valida el estado inicial.
5. `infrastructure` reserva el stock con un `UPDATE` atómico por producto; si uno falla, se revierte todo.
6. Se guarda el pedido con código único y se escribe la auditoría.
7. Se encola la notificación (BullMQ) y se emite el evento por WebSocket.
8. Se responde `201` con el pedido en estado PENDIENTE.

## 4b. Frontera atómica ampliada (spec 011)

`crear_pedido` sigue siendo la única frontera atómica de stock (RB-03) y ahora además genera el código
`AYM-XXXXXX` (con reintento ante colisión), copia el nombre del sector del puesto y deja los tiempos del subpedido
(`accepted_at`, `ready_at`, `picked_up_at`, `delivered_at`) a cargo de `cambiar_estado_subpedido`,
`recoger_subpedido` y `entregar_pedido`. La nueva `cotizar_pedido` (STABLE, sin bloqueos) calcula con la misma
fórmula (`subtotal_linea`) y no toca el stock. `catalog` conserva `categories` (slug, imagen, orden) y no toca tablas de `orders`.

## 5. Índice de decisiones (ADR)

| ADR                                                              | Decisión                                                 |
| ---------------------------------------------------------------- | -------------------------------------------------------- |
| [ADR-001](adr/ADR-001-stack-tecnologico.md)                      | Stack tecnológico                                        |
| [ADR-002](adr/ADR-002-monolito-modular-y-arquitectura-limpia.md) | Monolito modular y arquitectura limpia                   |
| [ADR-003](adr/ADR-003-postgresql-fuente-de-verdad-y-redis.md)    | PostgreSQL como fuente de verdad y Redis como acelerador |
| [ADR-004](adr/ADR-004-contratos-de-api.md)                       | Contratos de API                                         |
| [ADR-005](adr/ADR-005-despliegue-y-escalabilidad.md)             | Despliegue y escalabilidad                               |
| [ADR-006](adr/ADR-006-acceso-a-datos-drizzle.md)                 | Acceso a datos con Drizzle ORM y postgres.js             |
| [ADR-007](adr/ADR-007-eliminar-trabajador-de-puesto.md)          | Eliminar el actor "Trabajador de puesto" de la V1        |
| [ADR-008](adr/ADR-008-autenticacion-propia-y-sesiones.md)        | Autenticación propia en NestJS con sesiones revocables   |
