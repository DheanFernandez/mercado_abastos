# Tareas — Spec 012 (prueba de carga de 15 000 usuarios)

- [x] T001 Escenario `tests/load/usuarios-15k.js` (ramping-arrival-rate, 15 000 sesiones, umbrales, `sesiones_completadas`)
- [x] T002 Escenario `tests/load/capacidad.js` (escalones 100–1 500 req/s, aborto > 5 % de errores, tabla de capacidad)
- [x] T003 Orquestador de evidencia `tests/load/ejecutar-con-evidencia.mjs`
- [x] T004 Scripts `load:capacidad` y `load:usuarios-15k` en `package.json`
- [x] T005 Levantar el entorno local de carga (`pnpm load:env:up`)
- [x] T006 Ejecutar `pnpm load:capacidad` y revisar la evidencia (capacidad sostenida: 300 req/s)
- [x] T007 Ejecutar `pnpm load:usuarios-15k` y revisar la evidencia (14 732 sesiones, 0 % errores; `dropped_iterations` 267 > 150)
- [x] T008 Redactar `tests/load/evidencia/RESUMEN_PRUEBA_15000.txt` con los números reales
- [x] T009 `preAllocatedVUs` 500 → 800 en `usuarios-15k.js` y repetir la prueba (14 999 sesiones, 0 descartadas, todo en verde)
