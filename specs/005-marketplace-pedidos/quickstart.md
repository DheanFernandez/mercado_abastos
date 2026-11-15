# Guía de validación: Marketplace público, carrito y pedidos

Guía para comprobar la funcionalidad de punta a punta. Contrato: [contracts/openapi.yaml](contracts/openapi.yaml);
datos: [data-model.md](data-model.md); decisiones: [research.md](research.md).

## 1. Requisitos

- Docker (PostgreSQL 54320 y Redis 63790 de desarrollo; 54329 y 63799 de pruebas).
- `pnpm install`; variables de `apps/api/.env.example`.
- Migración aplicada: `pnpm dev` aplica las migraciones locales; en Supabase, `supabase db push`.
- Datos de demostración: `pnpm dev:seed-market`, `pnpm dev:seed-catalog` y `pnpm dev:seed-orders` (cliente de
  demostración, un segundo comerciante en FRU-02 y stock inicial).

## 2. Pruebas automáticas (desde la raíz)

```powershell
pnpm test                          # unitarias: dominio, esquemas, carrito, arquitectura
pnpm test:infra:up                 # Docker de pruebas
pnpm --filter api test:e2e         # integración: marketplace-*, pedidos-*, rb01-pedidos
pnpm test:web:e2e                  # Playwright a 375 px: compra-multivendedor
pnpm lint
pnpm build
```

Esperado: todo en verde. Las pruebas más importantes:

- `pedidos-concurrencia`: 20 peticiones simultáneas sobre stock 5 → 5 con 201, 15 con 409 `STOCK_INSUFICIENTE`, stock
  final 0, Σ movimientos `DESCUENTO` = 5.
- `rb01-pedidos`: el comerciante A no ve ni opera subpedidos de B (404 idéntico campo a campo).
- `pedidos-reglas`: un precio manipulado en la petición se ignora.
- `pedidos-transiciones`: matriz completa estado × acción × rol contra la función SQL y el dominio.

## 3. Recorrido a mano (API local o desplegada)

1. Sin sesión: `GET /marketplace/stores` lista solo puestos ACTIVOS con comerciante ACTIVO; `GET
/marketplace/products?q=platano` encuentra "Plátano de seda"; `GET /marketplace/products/{id}` de un producto
   inactivo → 404 `NO_ENCONTRADO` (idéntico a un id inexistente).
2. Detalle de producto: hasta 3 imágenes (principal primero), precio, modo de venta y `available`; el cuerpo **no**
   contiene `stock`.
3. Cliente: `POST /orders` con `Idempotency-Key: <uuid>` y 2 productos de 2 puestos (uno por kilo con `"0.250"`) →
   201 con 2 subpedidos `PENDIENTE`, total recalculado. Repetir la misma petición → 200 con el mismo pedido y el
   stock intacto respecto a la primera.
4. Enviar `priceCents: 1` dentro de un ítem: el total no cambia (se ignora).
5. Pedir más que el stock → 409 `STOCK_INSUFICIENTE` con `details.productos` y nada descontado. Desactivar un producto
   y pedirlo → 409 `OPERACION_NO_PERMITIDA`.
6. Comerciante de FRU-01: `GET /me/sub-orders?status=PENDIENTE` → su subpedido; `POST …/accept` → `ACEPTADO`; `POST
…/ready` → `LISTO`; `POST …/deliver` → `ENTREGADO`. Un subpedido de FRU-02 → 404.
7. Cliente: `GET /me/orders/{id}` muestra el estado por puesto; cancelar el subpedido PENDIENTE de FRU-02 → `CANCELADO`
   y el stock vuelve (un movimiento `DEVOLUCION`).
8. Admin: `GET /orders` lista todos los pedidos; no existe ninguna ruta de cambio para el admin.
9. Auditoría: `PEDIDO_CREADO`, `STOCK_DESCONTADO`, `SUBPEDIDO_ACEPTADO`, `SUBPEDIDO_LISTO`, `SUBPEDIDO_ENTREGADO`,
   `PEDIDO_CANCELADO`, `STOCK_DEVUELTO` presentes y sin datos personales.

## 4. Recorrido móvil (360–412 px)

Con el e2e `compra-multivendedor` o a mano en un celular: portada con tiendas → tienda → agregar un producto por kilo
(paso 0,25) y uno por unidad de otra tienda → carrito agrupado por puesto → ingresar como cliente → confirmar → "Mis
pedidos" → el comerciante acepta en su bandeja → el cliente ve el estado actualizado. Sin desplazamiento horizontal.

## 5. Verificación con Supabase real

1. **Antes de construir los endpoints** (verificación temprana): `pnpm --filter api pedidos:verificar` (usa
   `apps/api/.env.supabase`, ignorado) ejecuta la migración y las funciones dentro de una transacción que termina en
   `ROLLBACK`; confirma `unaccent`/`pg_trgm`, `search_path`, privilegios (`anon` y `authenticated` sin `EXECUTE`) y un
   `crear_pedido` completo. Nada queda en remoto.
2. **Despliegue:** `supabase db push --dry-run`, revisar, y solo con aprobación del usuario `supabase db push` contra el
   proyecto enlazado; después comprobar funciones, vista, `CHECK` de 48 acciones y `products.search_name` poblado;
   comprobar que una llamada a `/rest/v1/rpc/crear_pedido` con la clave `anon` es rechazada.
3. Flujo completo en la URL pública y en un celular real; registrar el resultado en `docs/evidencias/005.md`.
