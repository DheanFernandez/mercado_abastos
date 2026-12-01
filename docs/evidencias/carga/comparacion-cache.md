# Comparación con y sin caché Redis (carga-catalogo.js)

Con caché: `carga-catalogo-cache-on-2026-12-01T22-03-14.json` · Sin caché (CATALOGO_CACHE=off): `carga-catalogo-cache-off-2026-12-01T22-07-26.json`

| Métrica                   | Con caché | Sin caché |
| ------------------------- | --------: | --------: |
| Peticiones totales        |     52908 |     45676 |
| Rendimiento (req/s)       |     219.6 |     190.2 |
| Errores (http_req_failed) |    0.00 % |    0.00 % |
| Latencia media            |   19.1 ms |   61.8 ms |
| Latencia mediana          |   11.1 ms |   58.5 ms |
| Latencia p(90)            |   37.3 ms |  118.3 ms |
| Latencia p(95)            |   60.7 ms |  141.0 ms |
| Latencia máxima           |  307.7 ms |  315.1 ms |
| X-Cache: HIT              |     39520 |         0 |
| X-Cache: MISS             |       161 |         0 |
| X-Cache: BYPASS           |         0 |     34257 |
