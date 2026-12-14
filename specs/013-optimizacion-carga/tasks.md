# Tareas — Spec 013 (optimización de capacidad en local)

- [x] T001 Rama `013-optimizacion-carga` desde `012-prueba-carga-15k` (commit de la etapa 1: `3ff955b`)
- [x] T002 Línea base de capacidad con 1 proceso (`capacidad-base`, 22:47): 1 000 req/s sostenidas, techo 1 155
- [x] T003 Perfil de CPU de 1 proceso a 1 000 req/s (Redis/EVAL, log síncrono, Express, PostgreSQL)
- [x] T004 `scripts/load-cluster.mjs` (`node:cluster`, `API_WORKERS`, `API_CLUSTER_POLICY`, pool × workers ≤ 80)
- [x] T005 Reparto entre workers en Windows: `none` desigual (31,7/27,0/22,2/19,1 %), `rr` parejo (26,5/25,1/24,7/23,7 %) → `rr`, sin nginx
- [x] T006 Capacidad con 2 y 4 workers (6 y 8 no: con 4 la CPU ya llegaba al 100 %)
- [x] T007 `HTTP_ADAPTER` (express | fastify): adaptador, cookies, middlewares en `onRequest`, parser JSON, filtro de errores
- [x] T008 `LOG_REQUESTS` y `LOG_ASYNC` (pino.destination)
- [x] T009 `DB_POOL_MAX`
- [x] T010 `REDIS_AUTO_PIPELINING` y `RL_EVALSHA`; revisión de `commandTimeout` (sin cambios: 0 timeouts)
- [x] T011 `CATALOGO_HIT_CRUDO` (acierto de caché sin re-serializar)
- [x] T012 Unitarias (80/475), integración con Express (71/889) y con `HTTP_ADAPTER=fastify` (71/889, tras corregir
      `configurarApp` para decidir por el adaptador real y `maxParamLength`)
- [x] T013 Comparación con 1 proceso: línea base frente a Fastify + todos los ajustes (1 750 req/s sostenidas)
- [x] T014 Pruebas finales con cluster de 4 + Fastify + ajustes: `capacidad`, `usuarios-15k`, `usuarios-15k-rapido`
- [x] T015 `RESUMEN_PRUEBA_15000.txt` con todas las ejecuciones (las afectadas por el calor, aparte)
- [x] T016 Revisión del usuario de los cambios de autenticación con Fastify (`cookies.ts`) y del adaptador HTTP
      (CLAUDE.md): hecha el 2026-12-14; las decisiones se recogen en la spec (FR-001, FR-002, DC-01) y en T018–T024
- [x] T017 E2E principales de Playwright (auth, mercado, compra-multivendedor, rediseno-inicio-catalogo): 21/21

## Revisión del usuario (2026-12-14)

- [x] T018 Spec, plan y tareas con FR-001, FR-002 y DC-01 (`plan.md` nuevo)
- [x] T019 FR-001: `ENTORNO_CARGA` y la regla en `env.schema.ts`; `ENTORNO_CARGA=true` en `.env.load.example`; las
      variables que anotan `scripts/load-cluster.mjs` y `tests/load/ejecutar-con-evidencia.mjs`
- [x] T020 FR-001: pruebas unitarias del esquema (Fastify sin marca → error; con marca → acepta; Express o sin la
      variable → acepta)
- [x] T021 FR-001: integración de arranque en `test/adaptador-http.e2e-spec.ts` (Fastify sin marca no arranca; con
      marca arranca; Express o sin la variable arranca)
- [x] T022 FR-002: integración que lee `Set-Cookie` con Express y con Fastify (fechas fijas, vencida, borrado y
      registro real); si difieren, corregir `cookies.ts`
- [x] T023 DC-01: diferencia del lector de JSON registrada en la spec, sin cambiar el código
- [x] T024 Unitarias (80/479), integración con Express y con `HTTP_ADAPTER=fastify ENTORNO_CARGA=true` (72/897
      cada una), lint y typecheck en verde; commit y push de `013-optimizacion-carga`
