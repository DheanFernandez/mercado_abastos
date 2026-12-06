# Despliegue de la spec 011 (rediseño de la interfaz web y mejoras de apoyo)

**Solo con aprobación explícita del usuario en cada paso.** Este documento solo describe el orden; no se ha aplicado nada
(ni migración ni despliegues). El merge a `main` despliega automáticamente Render (API) y Vercel (web): si quieres el orden
exacto API → web, haz primero el despliegue manual de la API en Render y luego el de Vercel, o fusiona cuando la migración
ya esté aplicada y acepta que ambos arranquen casi a la vez (la API nueva es compatible hacia atrás con la web vieja: solo
añade campos y un endpoint).

## Orden exacto de los pasos

1. **Consulta SQL de caracteres corruptos** (Supabase → SQL editor, solo lectura). Ver el bloque siguiente.
2. **Migración** `supabase/migrations/20261205034629_rediseno_interfaz.sql`:
   `supabase db push --dry-run` (debe listar solo esa migración) y luego `supabase db push --remote`.
3. **API en Render** (variables sin cambios; ver "Variables").
4. **Web en Vercel**.
5. **Prueba en producción** (humo; ver "Prueba de humo").

## 1 · Consulta de caracteres corruptos en las categorías

El `slug` de cada categoría se deriva de su nombre al migrar, y la ruta de su imagen se deriva del `slug`
(`/images/categorias/<slug>.jpg`). Un nombre con un carácter corrupto (por ejemplo «L�cteos», con el carácter de
reemplazo U+FFFD) produciría un slug incorrecto (`l-cteos`). Ejecuta esta consulta **antes** de la migración; debe devolver
**0 filas**:

```sql
-- Nombres de categoría con el carácter de reemplazo (U+FFFD), caracteres de control o secuencias de mojibake típicas.
select id, name, is_active
from categories
where name like '%' || chr(65533) || '%'
   or name ~ '[[:cntrl:]]'
   or name ~ '(Ã.|Â.)'
order by name;

-- Vista general para revisar a ojo (nombres y cuántos productos tiene cada una).
select c.id, c.name, c.is_active, count(p.id) as productos
from categories c
left join products p on p.category_id = c.id
group by c.id, c.name, c.is_active
order by c.name;
```

Si aparece alguna fila: corrige el nombre (con el admin → Categorías → Editar, o con un `update categories set name = '…'
where id = '…'` revisado por ti) y vuelve a ejecutar la consulta hasta que dé 0 filas. Solo entonces aplica la migración.

## Qué hace la migración (resumen)

- `categories`: `slug` (único, derivado del nombre), `image_url` y `sort_order`.
- `orders.code` (AYM-XXXXXX, único, con relleno de los pedidos existentes).
- `sub_orders`: sector copiado y las horas de cada paso (`accepted_at`, `ready_at`, `picked_up_at`, `delivered_at`, con relleno
  desde la auditoría cuando existe).
- Funciones SQL nuevas (`subtotal_linea`, `generar_codigo_pedido`, `cotizar_pedido`) y reemplazo de las de la spec 009
  copiando su cuerpo vigente con solo las líneas de esta spec. **Ninguna regla de negocio cambia.**
- Auditoría: la lista de acciones válidas pasa de 70 a 71 (`CATEGORIA_EDITADA`).

## Variables

Sin variables nuevas. Se mantienen `MP_MODO=sandbox`, `ENVIO_TARIFA_FIJA`, `FRONT_URL_PAGO_RESULTADO` y `APP_WEB_URL`
(ver `docs/despliegue-pagos-008.md`).

## Paso manual B7 (panel de Mercado Pago)

El nombre del negocio que Mercado Pago muestra en «te llevaremos a …» se configura a mano en el panel de Mercado Pago
Developers → tu aplicación. Detalle en `specs/011-rediseno-interfaz-web/quickstart.md`, sección 7. No hay código que lo haga.

## Prueba de humo en producción

1. `GET /health/ready` responde 200 (PostgreSQL + Redis).
2. `/` carga con el hero y las categorías; `/catalogo` lista productos, filtra por categoría y ordena por precio.
3. Iniciar sesión como cliente → agregar productos de dos puestos → `/carrito` muestra subtotal, envío (S/ 5.00) y total.
4. Continuar → dirección → «Pagar con Mercado Pago · S/ X» (X igual al total del carrito) → pago de Sandbox.
5. El regreso muestra el ticket con código `AYM-XXXXXX`, el PIN de entrega visible y «Modo de prueba · sin dinero real».
6. `/pedidos` muestra el pedido en «En curso» con una sola etiqueta.
7. Admin → Pedidos: buscar el código encuentra el pedido; Admin → Categorías: editar orden e imagen.

## Reversión

La migración es aditiva (columnas nuevas, funciones reemplazadas por versiones compatibles). Revertir solo la API/web deja las
columnas y las funciones nuevas sin uso; no se pierden datos. El reemplazo de las funciones de la spec 009 se revierte
volviendo a aplicar su versión anterior (`20261129232804_repartidor_entrega.sql`).
