# Arquitectura del sistema

**Proyecto:** Plataforma Multivendedor para un Mercado de Abastos
**Versión:** 1.0 — 9 de octubre de 2026 (acordada antes de iniciar el desarrollo, tras las recomendaciones del docente)
**Estilo:** monolito modular con arquitectura limpia, backend sin estado, preparado para escalar horizontalmente.

> Este documento complementa la sección 8 de `ficha-maestra.md`. Cada decisión se justifica en detalle en
> `docs/arquitectura/adr/`. La imagen original del diagrama está en `docs/arquitectura/diagrama-arquitectura.png`.

---

## 1. Diagrama general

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

Versión en texto:

```
Clientes (PWA, Next.js en Vercel)
        │
   Cloudflare (DNS, HTTPS, CDN)
        │
┌─────────────── Backend NestJS · sin estado · N instancias ───────────────┐
│   API REST /api/v1 (módulos limpios)    │    WebSocket (tiempo real)       │
└──────┬──────────────────┬──────────────────┬──────────────────┬───────────┘
       │                  │                  │                  │
  PostgreSQL           Redis             Storage            Workers
 (fuente de verdad)  (caché y colas)   (docs privados)   (notificaciones, IA)
```

## 2. Capas y componentes

| Componente                | Tecnología                              | Responsabilidad                                                 |
| ------------------------- | --------------------------------------- | --------------------------------------------------------------- |
| Cliente                   | Next.js 16 (App Router) + Tailwind, PWA | Interfaz móvil primero; nunca escribe directo en la BD          |
| Borde                     | Cloudflare                              | DNS, HTTPS/TLS, CDN de estáticos, protección básica             |
| API                       | NestJS 12, TypeScript estricto          | Única puerta de reglas de negocio; REST + WebSocket             |
| Datos                     | PostgreSQL (Supabase)                   | Fuente de verdad: transacciones, restricciones, auditoría       |
| Acelerador                | Redis (Upstash)                         | Caché, reservas temporales, colas, rate limiting, pub/sub       |
| Archivos                  | Supabase Storage                        | Imágenes públicas; documentos de repartidores en bucket privado |
| Trabajos en segundo plano | BullMQ sobre Redis                      | Notificaciones, IA, expiración de reservas                      |
| Código compartido         | `packages/shared`                       | Tipos, enums de estados y esquemas de validación comunes        |

## 3. Monolito modular

Un solo backend desplegable, dividido en módulos por contexto de negocio:

| Módulo          | Contexto                                                                              |
| --------------- | ------------------------------------------------------------------------------------- |
| `auth`          | Usuarios, login, JWT, roles, permisos, suspensión                                     |
| `market`        | Mercado, sectores, puestos, comerciantes (uno por puesto, ADR-007), tiendas virtuales |
| `catalog`       | Productos, categorías, precios, imágenes, promociones                                 |
| `inventory`     | Stock físico/reservado/disponible, movimientos, alertas                               |
| `orders`        | Carrito, pedidos, máquina de estados, historial                                       |
| `couriers`      | Repartidores, verificación, documentos, QR, disponibilidad, reservas                  |
| `payments`      | Aviso de pago, validación, ajustes de pago                                            |
| `delivery`      | Compra por puestos, consolidación, delivery, PIN                                      |
| `incidents`     | Cancelaciones, devoluciones, incidencias, reclamos                                    |
| `notifications` | Notificaciones in-app y WebSocket                                                     |
| `ai`            | Asistente de búsqueda (adaptador del proveedor)                                       |
| `reports`       | Reportes y panel administrativo                                                       |
| `audit`         | Registro de acciones críticas                                                         |

**Reglas entre módulos**

- Un módulo nunca lee ni escribe tablas de otro módulo; usa su servicio público o un evento.
- Las dependencias entre módulos son explícitas (imports de NestJS), sin ciclos.

**Por qué no microservicios ahora:** con un desarrollador y un mes, los microservicios multiplican despliegues,
redes, consistencia distribuida y costos sin beneficio real a la escala del piloto. Un módulo bien aislado puede
extraerse como servicio cuando las métricas lo justifiquen (por ejemplo `notifications` o `ai`).

## 4. Arquitectura limpia dentro de cada módulo

```
apps/api/src/modules/<modulo>/
├── domain/          # Entidades, value objects, reglas RB, máquinas de estado. Sin NestJS ni BD.
├── application/     # Casos de uso (ej. CrearPedido, ValidarPago). Orquesta dominio + puertos.
├── infrastructure/  # Repositorios PostgreSQL, adaptadores Redis, Storage, IA. Implementa los puertos.
└── presentation/    # Controladores REST, gateways WebSocket, DTOs y validación de entrada.
```

- Las dependencias apuntan hacia adentro: presentation → application → domain; infrastructure implementa
  interfaces (puertos) definidas en application/domain.
- Las reglas RB viven en `domain` y se prueban con Vitest sin base de datos.

## 5. PostgreSQL como fuente de verdad y Redis como acelerador

| Dato                                                           | Dónde vive                         | Si se pierde de Redis          |
| -------------------------------------------------------------- | ---------------------------------- | ------------------------------ |
| Usuarios, puestos, productos, stock, pedidos, pagos, auditoría | PostgreSQL                         | — (nunca vive solo en Redis)   |
| Catálogo del marketplace en caché                              | Redis                              | Se vuelve a leer de PostgreSQL |
| Reserva temporal del repartidor (con expiración)               | Redis + confirmación en PostgreSQL | Se vuelve a reservar           |
| Colas de notificaciones, IA y expiraciones                     | Redis (BullMQ)                     | Se reintenta                   |
| Contadores de rate limiting                                    | Redis                              | Se reinicia el contador        |
| Pub/sub de WebSocket entre instancias                          | Redis                              | Reconexión del cliente         |

**Reserva atómica de stock (RB-02, RB-03):** descontar y verificar en una sola instrucción dentro de la transacción
del pedido:

```sql
UPDATE inventario
SET disponible = disponible - :cantidad,
    reservado  = reservado  + :cantidad
WHERE producto_id = :producto_id
  AND disponible >= :cantidad;
-- 0 filas afectadas = stock insuficiente → se revierte la transacción
```

Además, restricciones en la BD como red de seguridad: `CHECK (disponible >= 0)`, claves foráneas, código de pedido
`UNIQUE`.

**Asignación de repartidor (RB-04):** bloqueo con expiración en Redis para la reserva temporal + actualización
condicional en PostgreSQL (`WHERE estado = 'DISPONIBLE'`) para confirmarla. Si Redis falla, PostgreSQL sigue
impidiendo la doble asignación.

## 6. Escalabilidad

- **Backend sin estado:** autenticación con JWT; nada de sesiones en memoria. Se pueden ejecutar N instancias detrás
  de un balanceador.
- **WebSocket escalable:** adaptador Redis para que un evento emitido en una instancia llegue a clientes conectados
  a otra.
- **Caché del catálogo** para reducir lecturas a PostgreSQL en la operación más frecuente.
- **Trabajo pesado fuera de la petición:** notificaciones e IA van a colas y no frenan la respuesta al usuario.
- **Pool de conexiones** a PostgreSQL (pooler de Supabase) para soportar varias instancias.

## 7. Comunicación y contratos de API

| Aspecto            | Decisión                                                                     |
| ------------------ | ---------------------------------------------------------------------------- |
| Estilo             | REST versionado: `/api/v1/...`                                               |
| Documentación      | OpenAPI/Swagger generado por NestJS en `/api/docs`                           |
| Validación         | En el backend, con esquemas compartidos desde `packages/shared`              |
| Errores            | Formato uniforme: `{ statusCode, code, message, details? }`                  |
| Tiempo real        | WebSocket (eventos de pedido, repartidor, notificaciones)                    |
| Idempotencia       | Cabecera `Idempotency-Key` en crear pedido, validar pago y confirmar entrega |
| Autenticación      | `Authorization: Bearer <JWT>`; permisos por rol y propiedad del recurso      |
| Servicios externos | Adaptadores (puertos) para IA, correo y futuros pagos/mapas                  |

## 8. Seguridad

- Permisos verificados en el backend (rol + propiedad del recurso). RB-01: un comerciante solo accede a lo suyo; si
  no está autorizado, **403**.
- Documentos de repartidores en bucket privado, accesibles solo con URLs firmadas de corta duración y solo por admin.
- Contraseñas con hash seguro; secretos solo en variables de entorno.
- Rate limiting en endpoints públicos y de autenticación.
- Auditoría de toda operación crítica (RB-12).

## 9. Despliegue

| Pieza             | Servicio       | Plan inicial                                                                               |
| ----------------- | -------------- | ------------------------------------------------------------------------------------------ |
| Web               | Vercel         | Gratuito                                                                                   |
| API               | Render         | Gratuito en desarrollo; plan mínimo de pago antes del piloto si el arranque en frío afecta |
| BD + Storage      | Supabase       | Free                                                                                       |
| Redis             | Upstash        | Gratuito                                                                                   |
| Dominio, DNS, CDN | Cloudflare     | Dominio con costo asumido; resto gratuito                                                  |
| CI                | GitHub Actions | Lint, build y test en cada push/PR a `main`                                                |

## 10. Flujo de una petición (ejemplo: crear pedido)

1. El cliente envía `POST /api/v1/orders` con su JWT y una `Idempotency-Key`.
2. `presentation` valida el DTO; el guard verifica rol CLIENTE.
3. `application/CrearPedido` comprueba la idempotencia y abre una transacción.
4. `domain` calcula subtotales por puesto y valida el estado inicial.
5. `infrastructure` reserva stock con el `UPDATE` atómico por cada producto; si alguno falla, se revierte todo.
6. Se guarda el pedido con código único y se escribe la auditoría.
7. Se encola la notificación (BullMQ) y se emite el evento por WebSocket.
8. Se responde `201` con el pedido en estado PENDIENTE.
