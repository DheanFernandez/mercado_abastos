# Despliegue de la spec 009 (repartidor, liquidación y entrega con PIN)

Solo con aprobación del usuario. Orden:

1. **Merge** de `009-repartidor-entrega` a `main` con la CI en verde.
2. **Migración**: `supabase db push` aplica `20261129232804_repartidor_entrega.sql` (aditiva: `settlements`, columnas en
   `orders`, estado `RECOGIDO`, 70 acciones de auditoría, trigger de PIN, 5 funciones SQL; reemplaza
   `cambiar_estado_subpedido`). Genera PIN para los pedidos ya pagados. Hacerla ANTES de la API: la API nueva usa las
   funciones y la API vieja seguiría permitiendo `deliver` al comerciante.
3. **Variables** (API en Render): `REPARTIDOR_MAX_ACTIVOS` (opcional, por defecto 3). Sin cambios en Mercado Pago ni Vercel.
4. **Despliegue**: API (Render) y luego web (Vercel).
5. **Humo**: el admin crea un usuario REPARTIDOR (Usuarios) → el repartidor activa su cuenta → paga un pedido de prueba
   → comerciante marca listo → repartidor toma, recoge y entrega con el PIN → Resumen del admin.

Reversión: la migración es aditiva; revertir solo la API/web deja `RECOGIDO` y las tablas sin uso.
