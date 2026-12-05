# Caché del catálogo público

Cache-aside en **Redis** para los GET públicos del catálogo (criterio 11). Se añadió en el PR _cache-aside en Redis
del catálogo público, `Cache-Control` s-maxage y `X-Cache`_ (commit `f2199a0`). PostgreSQL sigue siendo la
fuente de verdad: Redis solo acelera (principio V de la constitución).

## Qué se cachea

| Endpoint (todos `GET`, públicos, sin sesión)                                            | ¿Cacheado?                                                                 |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `/api/v1/marketplace/categories`                                                        | Sí                                                                         |
| `/api/v1/marketplace/products` (búsqueda, filtros, cursor)                              | Sí                                                                         |
| `/api/v1/marketplace/stores/:stallId/products`                                          | Sí                                                                         |
| `/api/v1/marketplace/stores`                                                            | Sí                                                                         |
| `/api/v1/marketplace/products/:id` (detalle), `products/lookup` (carrito), `stores/:id` | **No**: el detalle y el carrito necesitan precio y disponibilidad vigentes |
| Todo lo demás (`/me/*`, `/orders`, `/auth/*`, `/admin/*`)                               | **No**: llevan datos de usuario; `Cache-Control: no-store` global          |

Código: [`catalogo-cache.ts`](../apps/api/src/common/http/catalogo-cache.ts),
[`cache-publica.ts`](../apps/api/src/common/http/cache-publica.ts),
[`invalidar-catalogo.ts`](../apps/api/src/common/http/invalidar-catalogo.ts). Se activa con `@CachePublica()` en la ruta.

## Cómo funciona

```mermaid
sequenceDiagram
    participant C as Cliente
    participant A as API (CachePublicaInterceptor)
    participant R as Redis
    participant P as PostgreSQL

    C->>A: GET /api/v1/marketplace/products?limit=20
    A->>R: GET cat:/api/v1/marketplace/products?limit=20
    alt hay valor (HIT)
        R-->>A: JSON guardado
        A-->>C: 200 · X-Cache: HIT · Cache-Control: public, s-maxage=60
    else no hay valor (MISS) o Redis no responde
        A->>P: consulta
        P-->>A: filas
        A->>R: SET … EX 60 + SADD cat:keys
        A-->>C: 200 · X-Cache: MISS · Cache-Control: public, s-maxage=60
    end
```

| Aspecto            | Valor                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Clave**          | `cat:` + URL completa con query (`originalUrl`). Otra búsqueda, categoría o cursor = otra clave. Si la URL pasa de 300 caracteres no se cachea (evita llenar Redis con búsquedas arbitrarias). |
| **TTL**            | **60 s** (`TTL_CATALOGO_SEGUNDOS`). Es el peor caso de dato viejo si falla la invalidación.                                                                                                    |
| **Índice**         | Set `cat:keys` con todas las claves vigentes (TTL 120 s), para poder invalidarlas juntas sin `KEYS *`.                                                                                         |
| **Solo éxitos**    | Un 400/404/429 nunca se guarda ni lleva la cabecera pública.                                                                                                                                   |
| **Fallo de Redis** | Se registra un aviso y se atiende desde PostgreSQL: la API sigue correcta (Redis con `commandTimeout: 500 ms` y sin cola offline, así que no cuelga).                                          |

### Invalidación

Cualquier escritura **correcta** sobre el catálogo vacía todas las claves `cat:*` antes de responder, así quien acaba
de editar ve el cambio en su siguiente lectura. Se aplica con `@InvalidaCatalogo()` a los controladores de escritura:

| Controlador                 | Escrituras                                             |
| --------------------------- | ------------------------------------------------------ |
| `categories.controller.ts`  | crear y editar categorías                              |
| `me-products.controller.ts` | crear/editar productos, estado, **stock**, imágenes    |
| `me-stalls.controller.ts`   | datos de la tienda, abrir/cerrar, imagen               |
| `stalls.controller.ts`      | alta, edición, estado y comerciante del puesto (admin) |

Las lecturas y las escrituras fallidas no invalidan. Si Redis falla al invalidar, los datos viejos caducan solos en ≤ 60 s.
Un pedido que descuenta stock **no** invalida el listado: el campo `available` del listado puede ir hasta 60 s
atrasado, pero el detalle y `lookup` (que no se cachean) y `crear_pedido` (que bloquea el stock en PostgreSQL) siempre
tienen el dato real, así que nunca se vende de más.

### Claves de la spec 011

- **Clave canónica:** la URL se normaliza ordenando los parámetros de la query (`?b=2&a=1` y `?a=1&b=2` comparten
  entrada), así que `categoria`, `orden`, `q` y `cursor` en cualquier orden no duplican caché.
- **Total de resultados:** `cat:total:<puesto|*>:<categoria|*>:<q>` guarda el `total` que devuelve el listado de
  productos (un `count` caro con filtros). Se invalida junto al resto de claves `cat:*` y, si Redis falla, se calcula
  en PostgreSQL (la caché solo acelera).
- **Cursor:** ahora es compuesto `{o,v,i}` (orden, valor, id) y solo vale con el `orden` con el que se emitió; el
  cursor antiguo `{n,i}` solo se acepta con `orden=nombre`. Ningún consumidor interno (web, IA, k6) lo decodifica.

### `Cache-Control` y CDN

Las respuestas cacheables llevan `Cache-Control: public, s-maxage=60, stale-while-revalidate=120` (el resto,
`no-store`). **Hoy ningún CDN lo aprovecha**: Render no tiene CDN y el proxy de Vercel para `/api/*` tiene el caché de
reescrituras desactivado (`x-vercel-enable-rewrite-caching: 0`). La capa efectiva es Redis; la cabecera deja la API
lista para un CDN delante de `api.ayacuchomarket.com` sin tocar código.

### Cabecera de demostración `X-Cache`

| Valor    | Significado                                                          |
| -------- | -------------------------------------------------------------------- |
| `HIT`    | La respuesta salió de Redis                                          |
| `MISS`   | Salió de PostgreSQL y quedó guardada 60 s                            |
| `BYPASS` | Caché desactivada (`CATALOGO_CACHE=off`); solo para pruebas de carga |

### Variable `CATALOGO_CACHE`

`on` (por defecto) o `off`. Existe **solo** para medir el efecto de la caché en las pruebas de carga locales
([`tests/load/README.md`](../tests/load/README.md)). En producción no se define (queda `on`). Con `off` la API ni lee
ni escribe en Redis y responde `X-Cache: BYPASS`.

## Cómo demostrarlo

### 1. Producción, con `curl` (una petición cada vez; respeta el límite de 120/min por IP)

```powershell
# Primera: MISS. Segunda (dentro de 60 s): HIT
curl.exe -si "https://api.ayacuchomarket.com/api/v1/marketplace/categories" | Select-String "^HTTP|x-cache|cache-control"
curl.exe -si "https://api.ayacuchomarket.com/api/v1/marketplace/categories" | Select-String "^HTTP|x-cache|cache-control"
```

Esperado:

```text
HTTP/1.1 200 OK
Cache-Control: public, s-maxage=60, stale-while-revalidate=120
X-Cache: MISS        ← en la segunda: HIT
```

### 2. Invalidación

1. `GET` de `…/marketplace/products?limit=20` dos veces → `MISS`, `HIT`.
2. Como comerciante (web) cambia el precio o el stock de un producto.
3. Repite el `GET` → `MISS` (la caché se vació) y el listado ya muestra el cambio. La siguiente vuelve a ser `HIT`.

### 3. Dentro de Redis

En Upstash → _Data Browser_ (o `redis-cli` en local): claves `cat:/api/v1/marketplace/…` con TTL ≤ 60 y el set `cat:keys`.

```powershell
docker exec mercado-abastos-load-redis-1 redis-cli --scan --pattern "cat:*"
docker exec mercado-abastos-load-redis-1 redis-cli ttl "cat:/api/v1/marketplace/categories"
```

### 4. Con k6 (local): con y sin caché

```powershell
pnpm load:env:up
pnpm load:catalogo:con-cache     # reinicia la API con CATALOGO_CACHE=on  y corre carga-catalogo (≈ 4 min)
pnpm load:catalogo:sin-cache     # reinicia la API con CATALOGO_CACHE=off y corre lo mismo
pnpm load:comparar               # tabla lado a lado en tests/load/resultados/comparacion-cache.md
```

La evidencia de la comparación oficial (100 VUs, mismas condiciones) está en [`docs/evidencias/carga/`](evidencias/carga/comparacion-cache-3-corrida.md): con caché mediana 16,8 ms, p(95) 127,5 ms, 208 req/s y 37 417 `HIT` (75 % de las peticiones); sin caché mediana 32,7 ms, p(95) 111,5 ms y 202 req/s; 0 % de errores en ambas. La caché reduce la mediana a la mitad y descarga a PostgreSQL; en el p(95) no hay ventaja en esa máquina. Hubo una corrida anterior con caché bajo carga del equipo (p(95) 542 ms) que no es la comparación oficial.

### 5. Pruebas automáticas

[`cache-publica.spec.ts`](../apps/api/src/common/http/cache-publica.spec.ts) (MISS → HIT, solo éxitos, Redis caído,
invalidación, `BYPASS`) y [`marketplace-publico.e2e-spec.ts`](../apps/api/test/marketplace-publico.e2e-spec.ts) con Redis real.
