# Productos de demostración (`scripts/seed-demo.ts`)

Carga 30 productos de mercado (frutas, verduras, tubérculos, carnes, abarrotes y lácteos) en los puestos demo
**FRU-01, FRU-02, CAR-01, ABA-01 y LAC-01**, con precio, categoría, stock y foto. Usa solo endpoints
existentes de la API: `POST /auth/login`, `GET /categories`, `GET /me/stalls`, `GET` y `POST /me/stalls/:id/products`
y la subida de imágenes (`/images/upload-url` + `/images`). No toca la base de datos ni migraciones.

## Cómo correrlo

Node 24, sin dependencias. Desde la raíz del repo (PowerShell):

```powershell
$env:API_URL = 'http://127.0.0.1:4000/api/v1'
$env:COMERCIANTE_EMAILS = 'comerciante1@mercado.local,comerciante2@mercado.local,comerciante4@mercado.local'
$env:COMERCIANTE_PASSWORD = 'comerciante-local-123'
node scripts/seed-demo.ts
```

| Variable               | Para qué                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `API_URL`              | Base de la API con el prefijo `/api/v1`                                                                  |
| `COMERCIANTE_EMAILS`   | Comerciantes (separados por coma) dueños de los puestos: c1 → CAR-01, c2 → FRU-01/02, c4 → ABA-01/LAC-01 |
| `COMERCIANTE_PASSWORD` | Contraseña (la misma para todos)                                                                         |

**No se ejecuta solo contra producción.** Nunca guardes credenciales en el repo: pásalas por variables de entorno
en el momento. Para correrlo en un entorno real, el equipo decide y lo ejecuta a mano.

## Requisitos

- Los puestos demo existen y están ACTIVOS (`pnpm dev:seed-market`). VER-01 está suspendido, por eso las verduras van en FRU-02.
- Las categorías **Frutas, Verduras, Tubérculos, Abarrotes, Carnes y Lácteos** existen y están activas. Si falta alguna,
  el script lo avisa y omite esos productos; créala como admin (`POST /categories`) y repite.
- Fotos: el entorno necesita Supabase Storage (en el Docker local no hay, y el script avisa «Sin foto» pero crea el producto).

## Idempotencia

Antes de crear, lista los productos del puesto: si existe uno con el mismo **nombre + puesto** (sin distinguir mayúsculas)
no lo duplica ni lo modifica. Se puede repetir sin riesgo. Un producto creado sin foto (Storage caído) no recibe la foto
en la repetición: agrégala desde la pantalla del producto.

## Fotos

Están en `apps/web/public/productos/` (640 px, Wikimedia Commons, licencias CC0, dominio público, CC BY o CC BY-SA).
Autores y licencias en [`apps/web/public/productos/CREDITOS.md`](../apps/web/public/productos/CREDITOS.md).
