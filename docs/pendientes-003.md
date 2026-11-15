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

## Hallazgos de `/speckit-analyze` (2026-11-14, bloque C cerrado; sin críticos ni altos)

Se resuelven en el cierre (T064) o en la convergencia del 28-nov.

- **MEDIO, decisiones no recogidas en spec/plan:** la imagen de la tienda sigue la regla de la 002
  (SUSPENDIDO solo lectura, INACTIVO editable) mientras FR-010 exige puesto ACTIVO para productos; cambiar la
  imagen principal se audita como `PRODUCTO_ACTUALIZADO` (`cambios.imagenPrincipal`) y reemplazar la imagen
  de tienda audita `IMAGEN_QUITADA` + `IMAGEN_SUBIDA`. FR-019 y FR-026 no lo dicen. Añadirlo a la spec en T064.
- **MEDIO, SC-007 sin comprobación:** la lista de 200 productos con miniaturas en menos de 3 s no tiene tarea
  ni medición (solo el diseño de una consulta sin N+1). Medirla con la semilla en la convergencia.
- **BAJO, FR-020:** la spec dice "avisar" si la imagen comprimida supera 2 MB; la web lo trata como error y no
  sube. Alinear el texto de FR-020 con el comportamiento.
- **BAJO, estado de la spec y del plan:** ambos dicen "Borrador (pendiente de aprobación)"; pasar a
  Aprobada en T064.
- **BAJO, pruebas de la web:** `apps/web` no tiene runner unitario; `solesACentimos` y `dimensionesFinales`
  solo se cubren por el e2e. Valorar Vitest en la web cuando haya más lógica de cliente.
- **BAJO, SC-003** (producto con foto en menos de 2 min) no se mide; el e2e lo recorre en unos 20 s.

## Hallazgos de la verificación en producción (2026-11-15)

Para la convergencia del 28-nov (T063).

- **BAJO, formato del stock:** mostrar el stock sin ceros sobrantes ("18 kg" en vez de "18.000 kg"). Afecta a
  `formatoStock` en `apps/web/src/lib/catalogo/precio.ts` (modo por kilo; conservar los decimales
  significativos, p. ej. "8.5 kg") y a las pantallas de lista, detalle y ajuste de stock.
