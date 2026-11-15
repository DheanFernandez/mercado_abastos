# Pendientes para la Spec 003 (productos)

Trabajo que otras specs dejan para la 003. Al redactar su spec, incorpora cada línea o descártala
explícitamente.

- **Imagen de la tienda (desde la 002, 2026-11-14):** subir la imagen de la tienda reutilizando la subida
  a Storage de los productos, rellenar `stores.image_path` (`imageUrl` en la API) y mostrar un marcador
  genérico cuando la tienda no tenga imagen ("Mi tienda" y el puesto del admin). Ver
  `specs/002-mercado-puestos/spec.md`, caso límite "Imagen".

## Diferidos por la 003 (a otras specs o a la convergencia)

- **Objetos huérfanos en Storage (2026-11-14):** una subida firmada que nunca se confirma deja un objeto
  en el bucket `mercado-imagenes` sin imagen asociada (inofensivo: no se sirve en ningún listado). La
  limpieza (listar objetos sin fila en `product_images` ni `stores.image_path` y borrarlos tras N días)
  queda **diferida a la convergencia del 28-nov**.
- **Imagen de tienda en el puesto del admin:** además de "Mi tienda", el detalle del puesto del admin
  debe mostrar la imagen o el marcador genérico (spec 003, fase 9, T058).

## Decisiones aceptadas en la sesión del 2026-11-14 (bloques A y B)

- **Imagen de tienda:** mantiene la regla de la 002 (SUSPENDIDO solo lectura, INACTIVO editable); no se
  unifica con la de productos (que exigen puesto ACTIVO).
- **Caché de la CDN de Storage:** una imagen borrada puede seguir sirviéndose por su URL pública hasta
  1 h (`cache-control: max-age=3600`). Aceptado; las rutas llevan UUID por imagen, así que nunca se sirve
  una versión obsoleta de una imagen reemplazada.
- **Llamada a Storage dentro de la transacción:** la confirmación de una imagen consulta `info` del objeto
  mientras el producto (o el puesto, en la tienda) está bloqueado. Es una consulta corta; aceptado. Si
  Storage se volviera lento, sacar `info` antes de la transacción y revalidar tras el bloqueo.
