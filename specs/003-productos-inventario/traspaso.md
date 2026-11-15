# Traspaso de la spec 003 (productos-inventario)

Rama `003-productos-inventario`, escrito el 2026-11-14. Spec, plan y tareas aprobados; `tasks.md` marca
T001–T048a como hechas. Quedan T049–T065 (bloque C).

## Estado

- **Bloque A (fases 1–5), hecho:** migración, esquemas zod, puerto de Storage, categorías, productos y
  stock. Commits `a0574d5` a `2e44026`.
- **Bloque B (fases 6–8), hecho:** T034a contra Storage real (18/18), imágenes de producto y de tienda,
  matriz RB-01 de 13 operaciones, semilla `pnpm dev:seed-catalog`. Commits `6b0ef67` a `305f7a4`.
- Pruebas: 333 unitarias (api) + 34 (shared); 522 de integración (la última corrida completa dejó 1
  fallo, corregido y verificado solo; no se repitió la suite entera). `rutas-declaradas` pasa con 16 rutas.
- Dos pruebas de otras specs fallan a veces con la máquina cargada y pasan solas: `market-concurrencia`
  y `auth-login` ("responde en menos de 1 s").

## Producción (ya hecho)

- La migración `20261115021130_productos_inventario.sql` y el bucket `mercado-imagenes` YA están en
  Supabase producción (`supabase db push --remote --yes`, confirmado por el usuario).
- El código desplegado en Render sigue siendo el de la 002.
- **Antes del merge, en Render:** `ALMACEN_IMAGENES=supabase` (obligatoria: sin ella la API no arranca en
  producción) y `STORAGE_BUCKET=mercado-imagenes`. `SUPABASE_URL` y la clave de servicio ya existen.
- Vercel no necesita variables nuevas.

## Decisiones no recogidas en spec/plan

- Imagen de tienda con la regla de la 002 (SUSPENDIDO solo lectura, INACTIVO editable); CDN de 1 h tras
  borrar y `info` dentro de la transacción: aceptados (ver `docs/pendientes-003.md`).
- Rutas de imagen de tienda en el contrato como `{id}` (no `{stallId}`), como las de la 002.
- Reemplazar la imagen de tienda audita `IMAGEN_QUITADA` + `IMAGEN_SUBIDA` con entidad `TIENDA`.
- Cambiar la imagen principal se audita como `PRODUCTO_ACTUALIZADO` (`cambios.imagenPrincipal`).
- Sin tabla de subidas pendientes: la ruta codifica puesto y producto. Quitada `MODO_VENTA_INMUTABLE`.
- Claves reales solo en `apps/api/.env.supabase` (ignorado); `pnpm --filter api storage:verificar`.

## Pendientes

- Objetos huérfanos en Storage: limpieza diferida a la convergencia del 28-nov.
- Bloque C: leer `apps/web/AGENTS.md` y la guía de Next 16; pantallas (admin categorías; comerciante
  lista, crear/editar, imágenes, stock; imagen en Mi tienda y en el puesto del admin), compresión a WebP
  1280 px en cliente, e2e Playwright a 375 px (`apps/web/e2e/producto-con-imagen.spec.ts`), revisión a
  360/375/412 px, quickstart §2–§5, `/speckit-analyze` y `/speckit-converge`, `docs/evidencias/003.md`
  (ya tiene T034a), PR, CI en verde, despliegue y comprobación en la URL pública.
- Parar al terminar el bloque C (regla por bloque, solo para la 003).
