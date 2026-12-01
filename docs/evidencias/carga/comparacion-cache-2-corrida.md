# Comparación con y sin caché Redis (carga-catalogo.js)

Con caché: `carga-catalogo-cache-on-2026-12-01T22-46-44.json` · Sin caché (CATALOGO_CACHE=off): `carga-catalogo-cache-off-2026-12-01T22-53-32.json`

| Métrica                   | Con caché | Sin caché |
| ------------------------- | --------: | --------: |
| Peticiones totales        |     39756 |     48828 |
| Rendimiento (req/s)       |     165.0 |     202.6 |
| Errores (http_req_failed) |    0.00 % |    0.00 % |
| Latencia media            |  106.1 ms |   41.1 ms |
| Latencia mediana          |   22.0 ms |   31.7 ms |
| Latencia p(90)            |  314.7 ms |   87.5 ms |
| Latencia p(95)            |  542.4 ms |  110.0 ms |
| Latencia máxima           | 3202.8 ms |  257.0 ms |
| X-Cache: HIT              |     29562 |         0 |
| X-Cache: MISS             |       255 |         0 |
| X-Cache: BYPASS           |         0 |     36621 |
