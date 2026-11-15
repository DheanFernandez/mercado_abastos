# Traspaso de la spec 003 (productos-inventario)

Rama `003-productos-inventario` (2026-11-14). Spec, plan y tareas aprobados; `tasks.md` marca
T001–T062, T064 y T065 hechas. Queda solo T063 (convergencia, diferida al 28-nov).

## Estado

- **Bloque A (fases 1–5), hecho:** migración, esquemas zod, puerto de Storage, categorías, productos y
  stock. Commits `a0574d5` a `2e44026`.
- **Bloque B (fases 6–8), hecho:** T034a contra Storage real (18/18), imágenes de producto y de tienda,
  matriz RB-01 de 13 operaciones, semilla `pnpm dev:seed-catalog`. Commits `6b0ef67` a `305f7a4`.
- Pruebas: 333 unitarias (api) + 34 (shared); 522 de integración (la última corrida completa dejó 1
  fallo, corregido y verificado solo; no se repitió la suite entera). `rutas-declaradas` pasa con 16 rutas.
- `market-concurrencia` y `auth-login` (tiempo) fallan a veces con la máquina cargada; pasan solas.

## Producción (ya hecho)

- La migración `20261115021130_productos_inventario.sql` y el bucket `mercado-imagenes` YA están en
  Supabase producción (`supabase db push --remote --yes`, confirmado por el usuario).
- El código desplegado en Render sigue siendo el de la 002.
- **Antes del merge, en Render:** `ALMACEN_IMAGENES=supabase` (obligatoria: sin ella la API no arranca en
  producción) y `STORAGE_BUCKET=mercado-imagenes`. `SUPABASE_URL` y la clave de servicio ya existen; Vercel no necesita nada.

## Decisiones no recogidas en spec/plan

- Imagen de tienda con la regla de la 002 (SUSPENDIDO solo lectura, INACTIVO editable); CDN de 1 h tras
  borrar y `info` dentro de la transacción: aceptados (ver `docs/pendientes-003.md`).
- Rutas de imagen de tienda en el contrato como `{id}` (no `{stallId}`), como las de la 002.
- Reemplazar la imagen de tienda audita `IMAGEN_QUITADA` + `IMAGEN_SUBIDA` con entidad `TIENDA`.
- Cambiar la imagen principal se audita como `PRODUCTO_ACTUALIZADO` (`cambios.imagenPrincipal`).
- Sin tabla de subidas pendientes: la ruta codifica puesto y producto.

## Pendientes

- Objetos huérfanos en Storage: limpieza diferida a la convergencia del 28-nov.
- **Bloque C (fases 9–10), hecho y sin commitear:** pantallas web, compresión WebP 1280 px, e2e
  `producto-con-imagen.spec.ts`, capturas y sección en `docs/evidencias/003.md`. Web: 8/8 e2e.
- Quedan: T061 (quickstart §3 a mano), T062 (Supabase real con el despliegue), T063 (`/speckit-analyze`,
  `/speckit-converge`), T064 (evidencia final SC-001…SC-010, estado Aprobada), T065 (PR, CI, merge, despliegue).
- e2e web: necesita `pnpm dev:infra:up`, `dev:db:migrate`, `dev:seed-admin` y `pnpm dev`; al terminar, parar
  los procesos de los puertos 3000 y 4000.
