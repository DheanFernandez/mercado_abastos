# Guía de validación: Productos, categorías, imágenes e inventario básico

Guía para comprobar la funcionalidad de punta a punta. Contrato: [contracts/openapi.yaml](contracts/openapi.yaml);
datos: [data-model.md](data-model.md).

## 1. Requisitos

- Docker (PostgreSQL 54320 y Redis 63790 de desarrollo; 54329 y 63799 de pruebas).
- `pnpm install`; variables de `apps/api/.env.example` (`ALMACEN_IMAGENES=memoria` en local y pruebas).
- Migración aplicada: `pnpm dev` aplica las migraciones locales; en Supabase, `supabase db push`.

## 2. Pruebas automáticas (desde la raíz)

```powershell
pnpm test                          # unitarias: dominio, rutas de imagen, arquitectura
pnpm --filter api test:e2e         # integración: catalog-*.e2e-spec.ts y rb01-productos.e2e-spec.ts
pnpm lint
pnpm build
```

Esperado: todo en verde; la matriz RB-01 recorre cada operación de producto, imagen, imagen de tienda y
stock con puesto ajeno, inexistente, recién quitado e id no UUID.

## 3. Recorrido a mano (API local o desplegada)

1. Admin: crear la categoría "Frutas" (201) y repetir "frutas " (409 `NOMBRE_EN_USO`); renombrar y
   desactivar otra.
2. Comerciante de FRU-01: `GET /categories` solo muestra las activas.
3. Crear "Plátano de seda", POR_KILO, "kg", 350 céntimos, stock `10.000` (201). Precio `3.5`, `0` o stock
   `2.5` en un producto POR_UNIDAD → 400 con el campo.
4. Editar el precio a 380 (auditoría `PRODUCTO_ACTUALIZADO` con 350→380); desactivar y reactivar.
5. Ajustar el stock a `8.500` con motivo "merma" (auditoría `STOCK_AJUSTADO` 10.000→8.500); repetir el mismo
   valor: 200 sin auditoría.
6. Imagen: pedir `upload-url`, subir un WebP ≤ 2 MB a `uploadUrl`, confirmar con `path`: 201 y es la
   principal. Confirmar de nuevo: 200 sin duplicar. Pedir un permiso con 3 imágenes: 409.
7. Confirmar con una ruta `puestos/<otro puesto>/…`: 400 y nada registrado. Quitar una imagen: el objeto
   desaparece del bucket.
8. El comerciante de FRU-02 repite los pasos 3–7 sobre FRU-01: 403 idéntico al de un puesto inexistente y
   un registro `ACCESO_DENEGADO` por intento.
9. Admin suspende FRU-01: crear, editar, ajustar stock e imágenes → 409 `PUESTO_NO_ACTIVO`; listar sigue
   funcionando.

## 4. Pantallas (375 px; revisar también 360 y 412)

- `/admin/categorias`: crear, renombrar, activar/desactivar.
- `/mi-puesto/{id}/productos`: lista con filtros, miniaturas y marcador genérico.
- Crear y editar producto; subir foto desde el celular (se comprime a WebP ≤ 1280 px); cambiar la
  principal; quitar; ajustar stock. Imagen de tienda en la pantalla de la tienda.
- Sin desplazamiento horizontal en ninguna.
- e2e: `apps/web/e2e/producto-con-imagen.spec.ts` (camino crítico a 375 px, con la subida interceptada).

## 5. Verificación con Supabase real (al cierre)

1. `supabase db push` y comprobar en el panel que existe el bucket `mercado-imagenes` (público, 2 MB, tipos
   JPG/PNG/WebP) y que `storage.objects` no tiene políticas para `anon`/`authenticated`.
2. Con `ALMACEN_IMAGENES=supabase` en el despliegue, repetir el paso 6 y abrir la `url` pública de la imagen.
3. Comprobar que un `PUT` a otra ruta con la URL firmada falla y que listar el bucket con la clave `anon`
   no devuelve objetos.
4. Comprobar que los datos previos (sector Frutas, FRU-01, FRU-02, usuarios, tiendas) siguen intactos (SC-009).
