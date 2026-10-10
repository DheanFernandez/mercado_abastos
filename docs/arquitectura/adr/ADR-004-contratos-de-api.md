# ADR-004: Contratos de API

- **Estado:** Aceptado
- **Fecha:** 2026-10-10
- **Relacionado con:** Constitución, Principios III, VII y IX

## Contexto

El frontend (Next.js) y el backend (NestJS) se desarrollan en paralelo, guiados por las specs. Hace falta
un contrato estable y documentado, una validación única en el backend y respuestas de error predecibles.
También se necesita avisar en tiempo real de los cambios de estado del pedido y del repartidor. Por
último, en un entorno móvil con mala conexión los reintentos son habituales, y operaciones como crear un
pedido o validar un pago no pueden duplicarse.

## Decisión

| Aspecto            | Decisión                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Estilo             | REST versionado bajo `/api/v1/...`; recursos en plural (`/orders`, `/couriers`)                                                     |
| Documentación      | OpenAPI/Swagger generado por NestJS en `/api/docs`; las specs guardan sus contratos en `specs/NNN/contracts/`                       |
| Validación         | En el backend, con esquemas compartidos desde `packages/shared` (`@mercado/shared`); el frontend los reutiliza solo para usabilidad |
| Autenticación      | `Authorization: Bearer <JWT>`; permisos por rol y propiedad del recurso (403 si no autorizado)                                      |
| Errores            | Formato uniforme `{ statusCode, code, message, details? }`                                                                          |
| Tiempo real        | WebSocket (gateway NestJS) para eventos de pedido, repartidor y notificaciones; adaptador Redis entre instancias                    |
| Idempotencia       | Cabecera `Idempotency-Key` obligatoria en crear pedido, validar pago y confirmar entrega                                            |
| Servicios externos | Puertos/adaptadores para IA, correo y futuros pagos o mapas                                                                         |

### Formato de error

```json
{
  "statusCode": 409,
  "code": "STOCK_INSUFICIENTE",
  "message": "No hay stock suficiente para uno o más productos.",
  "details": { "productoId": "..." }
}
```

`code` es un identificador estable en MAYÚSCULAS, definido en `@mercado/shared`, para que el frontend
reaccione sin interpretar `message`.

### Idempotencia

- El cliente genera una clave (UUID) por cada intento lógico y la reenvía igual en los reintentos.
- El backend guarda la clave con el usuario, el endpoint, un hash del cuerpo y la respuesta. Ante una
  clave repetida devuelve la misma respuesta sin volver a ejecutar la operación. Si la clave es la misma
  pero el cuerpo es distinto, responde 422.
- La clave se guarda en PostgreSQL dentro de la misma transacción, para que también sea correcta si
  Redis no está.

### WebSocket

- Los eventos llevan nombres `contexto.evento` (ej. `pedido.estado_cambiado`) y un cuerpo tipado en
  `@mercado/shared`.
- WebSocket solo **notifica**. Toda acción del usuario entra por REST, para que las validaciones,
  la auditoría y la idempotencia ocurran siempre en el mismo lugar.

## Alternativas consideradas

- **GraphQL:** es flexible para el frontend, pero añade un esquema, resolvers y caché más complejos, y la
  idempotencia y los permisos por campo son más difíciles. No compensa en el plazo.
- **tRPC:** acopla mucho front y back y no genera OpenAPI estándar para documentar ni probar.
- **Server-Sent Events en lugar de WebSocket:** son suficientes para notificar, pero NestJS y su
  adaptador Redis resuelven ya el escalado de WebSocket.
- **Versionar por cabecera:** es menos visible y más difícil de probar que el prefijo `/api/v1`.

## Consecuencias

- ✅ Contrato explícito y navegable en `/api/docs`; las pruebas de integración se escriben contra él.
- ✅ Reintentos seguros en las tres operaciones críticas.
- ✅ Un solo origen de esquemas y códigos de error para web y api.
- ⚠ Cualquier cambio incompatible exige `/api/v2` o un período de convivencia.
- ⚠ Hay que limpiar periódicamente las claves de idempotencia antiguas.
