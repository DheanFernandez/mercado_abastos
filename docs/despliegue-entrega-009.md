# Despliegue de la spec 009 (repartidor, liquidación, entrega con PIN y dirección de entrega)

Solo con aprobación explícita del usuario en cada paso. El **merge a `main` despliega automáticamente Render (API) y
Vercel (web)**, así que la migración y la variable van ANTES del merge. Orden:

1. **Variable en Render**: `REPARTIDOR_MAX_ACTIVOS` (opcional; por defecto 3). Sin cambios en Mercado Pago ni en Vercel.
2. **Simular la migración**: `supabase db push --dry-run`. Debe listar solo `20261129232804_repartidor_entrega.sql`.
3. **Aplicar la migración**: `supabase db push --remote`.
   - Es aditiva: tabla `settlements`, columnas de asignación, PIN y `delivery_address` en `orders`, estado `RECOGIDO`,
     70 acciones de auditoría, trigger del PIN y 5 funciones nuevas.
   - Reemplaza `cambiar_estado_subpedido` (el comerciante ya no entrega) y `crear_pedido` (gana `p_direccion`, opcional).
   - Los pedidos ya pagados reciben PIN; los pedidos anteriores quedan con dirección NULL ("Sin dirección").
   - Compatibilidad: la API/web actuales (sin dirección) siguen creando pedidos mientras no se haga el merge, porque el
     parámetro nuevo de la función es opcional.
4. **Merge** de `009-repartidor-entrega` a `main` con la CI en verde (despliega Render y Vercel).
5. **Live / health**: esperar a que Render y Vercel estén _Live_ y comprobar `GET /health/ready` (PostgreSQL + Redis).
6. **Prueba de humo**: el admin crea un usuario REPARTIDOR (Usuarios) → el repartidor activa su cuenta → el cliente confirma
   un pedido escribiendo su dirección y lo paga → los comerciantes lo marcan listo → el repartidor lo toma, recoge y
   entrega con el PIN → el comerciante ve "Recogido · pagado" → el admin ve el Resumen.

Reversión: la migración es aditiva; revertir solo la API/web deja `RECOGIDO`, `settlements` y las columnas sin uso.
