# Comparación con y sin caché Redis (carga-catalogo.js)

Con caché: `carga-catalogo-cache-on-2026-12-01T23-45-12.json` · Sin caché (CATALOGO_CACHE=off): `carga-catalogo-cache-off-2026-12-01T23-50-10.json`

| Métrica                   | Con caché | Sin caché |
| ------------------------- | --------: | --------: |
| Peticiones totales        |     50128 |     48568 |
| Rendimiento (req/s)       |     208.0 |     201.5 |
| Errores (http_req_failed) |    0.00 % |    0.00 % |
| Latencia media            |   33.7 ms |   42.5 ms |
| Latencia mediana          |   16.8 ms |   32.7 ms |
| Latencia p(90)            |   73.3 ms |   87.9 ms |
| Latencia p(95)            |  127.5 ms |  111.5 ms |
| Latencia máxima           |  499.9 ms |  335.9 ms |
| X-Cache: HIT              |     37417 |         0 |
| X-Cache: MISS             |       179 |         0 |
| X-Cache: BYPASS           |         0 |     36426 |
