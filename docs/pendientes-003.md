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
