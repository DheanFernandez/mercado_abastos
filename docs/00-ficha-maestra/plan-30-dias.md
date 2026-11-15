# Plan de desarrollo SDD — 30 días

**Proyecto:** Plataforma Multivendedor para un Mercado de Abastos
**Periodo:** sábado 10 de octubre — domingo 8 de noviembre de 2026
**Entorno:** VS Code · Claude Code (agente principal) · Spec Kit · GitHub Copilot (apoyo) · GitHub
**Versión:** 1.2 — 11 de octubre de 2026 (1.1: añade Redis y ajusta herramientas a las versiones instaladas; 1.2: elimina el actor "Trabajador de puesto", ver ADR-007)

> La ficha maestra (`ficha-maestra.md`) define **qué** se construye. Este plan define **cómo y cuándo**.
> Cada día tiene un entregable verificable. Si un día termina sin su entregable, se recupera en el domingo de
> convergencia de esa semana, nunca acumulándolo a la siguiente.

---

## 1. Estrategia

1. **Desplegar desde el día 1.** Cada funcionalidad se prueba en el entorno real.
2. **Camino crítico primero:** cliente → carrito → repartidor → pago → compra → entrega. Promociones, IA y reportes después.
3. **Una spec por funcionalidad** (001–017), cada una en su rama, con el ciclo SDD completo.
4. **Claude Code implementa; el usuario decide y revisa.** El usuario aprueba specs y planes, revisa diffs y fusiona.
5. **Un día de convergencia por semana** (domingo): cerrar pendientes, desplegar, probar en celular, evidencias.

## 2. Hitos

| Hito                | Fecha      | Qué debe funcionar en el entorno público                                                       |
| ------------------- | ---------- | ---------------------------------------------------------------------------------------------- |
| H0 · Base lista     | Dom 11 oct | Repo, monorepo, CI, constitución, web + API + BD + Redis desplegados y conectados              |
| H1 · Catálogo       | Dom 18 oct | Usuarios y roles; comerciante gestiona puesto, tienda, productos e inventario sin sobreventa   |
| H2 · Compra y pago  | Dom 25 oct | Cliente compra en varios puestos, elige repartidor verificado y el pago queda validado         |
| H3 · Flujo completo | Dom 1 nov  | Compra por puestos, peso/precio, consolidación, delivery, PIN, incidencias, notificaciones, IA |
| H4 · Entrega final  | Dom 8 nov  | Reportes, admin, carga/seguridad, piloto real, documentación y demo                            |

## 3. Herramientas

| Herramienta                          | Rol                                                                 | Cuándo                                          |
| ------------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------- |
| Spec Kit (`specify`)                 | Constitución, specs, planes, tareas y comandos `/speckit.*`         | Inicio de cada funcionalidad                    |
| Claude Code (VS Code)                | Agente principal: ejecuta `/speckit.*`, implementa, prueba, corrige | Todo el ciclo                                   |
| GitHub Copilot                       | Autocompletado y ediciones pequeñas                                 | Correcciones puntuales; **no** implementa specs |
| GitHub                               | Repo, ramas por spec, PR, Projects, Actions (CI)                    | Cada commit y merge                             |
| Supabase                             | PostgreSQL, Storage, migraciones con Supabase CLI                   | Desde el día 1                                  |
| Upstash Redis                        | Caché, reservas con expiración, colas BullMQ, rate limiting         | Semana 2 en adelante                            |
| Vercel / Render                      | Hosting de Next.js / NestJS                                         | Despliegue continuo desde `main`                |
| Cloudflare                           | Dominio, DNS, HTTPS, CDN                                            | Día 1 (DNS) y semana 4 (dominio final)          |
| Vitest · Supertest · Playwright · k6 | Unitarias, integración, E2E, carga                                  | Ver sección 8                                   |

> **Regla:** lo que está en `tasks.md` lo implementa Claude Code. Copilot no edita la misma funcionalidad en paralelo.

**Versiones reales del Día 0:** Node 24, pnpm 11, Next.js 16, NestJS 12 (trae Vitest y oxlint), TypeScript 6 en la API.

## 4. Ciclo SDD por funcionalidad

| Paso         | Comando                                   | Qué hace el usuario                            | Salida verificable                       |
| ------------ | ----------------------------------------- | ---------------------------------------------- | ---------------------------------------- |
| 1. Specify   | `/speckit.specify <descripción>`          | Describir la funcionalidad con sus reglas RB   | `spec.md` con historias y criterios      |
| 2. Clarify   | `/speckit.clarify`                        | Responder ambigüedades                         | Aclaraciones en `spec.md`                |
| 3. Plan      | `/speckit.plan <stack y restricciones>`   | Revisar modelo de datos, endpoints, decisiones | `plan.md`, `data-model.md`, `contracts/` |
| 4. Tasks     | `/speckit.tasks`                          | Verificar orden y que incluya pruebas          | `tasks.md`                               |
| 5. Analyze   | `/speckit.analyze`                        | Corregir inconsistencias antes de programar    | Informe sin problemas críticos           |
| 6. Implement | `/speckit.implement`                      | Revisar diffs por fase; ejecutar la app        | Código + pruebas en la rama              |
| 7. Test      | `pnpm test`, `pnpm --filter api test:e2e` | Confirmar que todo pasa local y en CI          | CI en verde                              |
| 8. Converge  | Pedir comparación spec vs. código         | Cerrar diferencias o actualizar la spec        | Criterios de aceptación cumplidos        |
| 9. Evidencia | commit, PR, merge, deploy                 | Capturas y nota                                | `docs/evidencias/NNN.md`                 |

### Definición de terminado (DoD) de cada spec

- Todos los criterios de aceptación de `spec.md` comprobados uno por uno.
- Pruebas unitarias de sus reglas de negocio y al menos una de integración por endpoint crítico.
- Permisos verificados: un rol sin autorización recibe **403**.
- Acciones críticas escriben en auditoría.
- Pantallas usables en celular (360–412 px).
- CI en verde, PR fusionado y desplegado; evidencia en `docs/evidencias/NNN.md`.

## 5. Mapa de especificaciones

Prioridad: **Crítica** = sin ella no hay flujo; **Alta** = exigida por la ficha; **Media** = reducible a versión mínima.

| Spec                     | Módulos que cubre                                                                                                                                          | Reglas              | Prioridad |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------- |
| 001-auth-usuarios        | Usuarios, autenticación, roles (cliente, comerciante, repartidor, admin), permisos, suspensión, auditoría base                                             | RB-12               | Crítica   |
| 002-mercado-puestos      | Mercado, puestos, comerciantes (uno por puesto), tiendas virtuales                                                                                         | RB-01               | Crítica   |
| 003-productos-inventario | Productos, categorías, unidad/peso/presentación, imágenes (Storage), precios y stock con ajuste manual auditado (fusiona 003 y 004; sin descuento atómico) | RB-01               | Crítica   |
| 004-inventario           | Fusionada en 003. El descuento atómico sin sobreventa (RB-02, RB-03) y los movimientos pasan a la spec de pedidos y reservas                               | RB-02, RB-03        | Crítica   |
| 005-marketplace          | Catálogo, búsqueda, filtros, detalle, ubicación (caché Redis)                                                                                              | —                   | Crítica   |
| 006-carrito-pedidos      | Carrito multivendedor, pedido con código único, estados, historial, idempotencia                                                                           | RB-02               | Crítica   |
| 007-repartidores         | Registro, documentos privados, QR Yape/Plin, verificación, suspensión                                                                                      | RB-05, RB-06        | Crítica   |
| 008-seleccion-reparto    | Disponibilidad, selección, reserva temporal (Redis + BD), tarifa                                                                                           | RB-04, RB-05        | Crítica   |
| 009-pago-directo         | QR tras aceptación, aviso de pago, validación, auditoría                                                                                                   | RB-06, RB-07, RB-08 | Crítica   |
| 010-compra-puestos       | Lista por puestos, progreso, peso, variaciones de precio, ajustes de pago                                                                                  | RB-09               | Crítica   |
| 011-delivery-entrega     | Consolidación, delivery, PIN, retorno a DISPONIBLE                                                                                                         | RB-09, RB-10, RB-11 | Crítica   |
| 012-excepciones          | Cancelaciones, devoluciones, incidencias, reclamos, liberación de reservas                                                                                 | RB-11, RB-12        | Alta      |
| 013-notificaciones       | In-app por evento + WebSocket + cola BullMQ                                                                                                                | —                   | Alta      |
| 014-promociones          | Descuentos por comerciante con vigencia y aislamiento                                                                                                      | RB-01               | Media     |
| 015-ia-busqueda          | Lenguaje natural, adaptador, límite de gasto, fallback                                                                                                     | —                   | Alta      |
| 016-reportes-admin       | Reportes, panel admin, parámetros, consulta de auditoría                                                                                                   | RB-12               | Alta      |
| 017-pwa-hardening        | PWA, observabilidad, seguridad, rate limiting, rendimiento                                                                                                 | RNF                 | Alta      |

## 6. Cronograma día a día

"Spec" = specify → clarify → plan → tasks → analyze. "Impl." = implement + pruebas + merge + deploy.

### Semana 0 · Preparación

| Día | Fecha      | Trabajo                                                                                         | Entregable                        | Estado |
| --- | ---------- | ----------------------------------------------------------------------------------------------- | --------------------------------- | ------ |
| D0  | Sáb 10 oct | Herramientas, repo GitHub, Spec Kit, monorepo (web, api, shared), CI                            | CI en verde                       | ✅     |
| D1  | Dom 11 oct | Constitución, CLAUDE.md, ADRs; cuentas Supabase, Upstash, Render, Vercel; deploy conectado a BD | **H0**: URL pública que lee la BD | ⏳     |

### Semana 1 · Base y catálogo

| Día | Fecha      | Trabajo                                                                      | Entregable                            |
| --- | ---------- | ---------------------------------------------------------------------------- | ------------------------------------- |
| D2  | Lun 12 oct | Spec 001 auth-usuarios (con auditoría base y roles)                          | spec, plan y tasks aprobados          |
| D3  | Mar 13 oct | Impl. 001: registro, login, recuperación, JWT, guards, suspensión, auditoría | Login real en producción              |
| D4  | Mié 14 oct | Spec 002 + inicio impl.: sectores, puestos, comerciantes                     | Modelo migrado                        |
| D5  | Jue 15 oct | Impl. 002: tiendas virtuales, panel comerciante y admin, RB-01 con pruebas   | Comerciante gestiona su puesto        |
| D6  | Vie 16 oct | Spec + impl. 003 productos, categorías, precios, imágenes en Storage         | Producto con imagen                   |
| D7  | Sáb 17 oct | Spec + impl. 004 inventario atómico, movimientos, alertas                    | Prueba de concurrencia sin sobreventa |
| D8  | Dom 18 oct | Convergencia, prueba en celular, evidencias, datos semilla                   | **H1**                                |

### Semana 2 · Compra, repartidor y pago

| Día | Fecha      | Trabajo                                                                               | Entregable                       |
| --- | ---------- | ------------------------------------------------------------------------------------- | -------------------------------- |
| D9  | Lun 19 oct | Spec + impl. 005 marketplace (móvil primero, caché Redis del catálogo)                | Cliente navega el catálogo       |
| D10 | Mar 20 oct | Spec 006 + impl. carrito multivendedor                                                | Carrito con varios puestos       |
| D11 | Mié 21 oct | Impl. 006: pedido, código único, reserva de stock, estados, idempotencia              | Pruebas de transiciones          |
| D12 | Jue 22 oct | Spec + impl. 007 repartidores, documentos privados, verificación                      | Repartidor PENDIENTE → APROBADO  |
| D13 | Vie 23 oct | Spec + impl. 008 reserva temporal con expiración (Redis) y confirmación atómica en BD | Prueba de doble reserva superada |
| D14 | Sáb 24 oct | Spec + impl. 009 pago directo y validación                                            | Pedido en PAGO VALIDADO          |
| D15 | Dom 25 oct | Convergencia; prueba real con dos celulares                                           | **H2**                           |

### Semana 3 · Operación completa

| Día | Fecha      | Trabajo                                                                                         | Entregable                             |
| --- | ---------- | ----------------------------------------------------------------------------------------------- | -------------------------------------- |
| D16 | Lun 26 oct | Spec 010 + impl. lista por puesto, progreso, agotados                                           | Compras marcadas por puesto            |
| D17 | Mar 27 oct | Impl. 010: peso con tolerancia, variación de precio, ajustes de pago                            | Ajuste aprobado por el cliente         |
| D18 | Mié 28 oct | Spec + impl. 011 consolidación, EN CAMINO, PIN, retorno a DISPONIBLE                            | Pedido ENTREGADO con PIN               |
| D19 | Jue 29 oct | Spec + impl. 012 cancelaciones, devoluciones, incidencias                                       | Cancelación libera reservas            |
| D20 | Vie 30 oct | Spec + impl. 013 notificaciones (WebSocket + BullMQ) y 014 promociones (mínima si falta tiempo) | Notificación por cada cambio de estado |
| D21 | Sáb 31 oct | Spec + impl. 015 IA de búsqueda con adaptador y fallback                                        | IA caída ≠ marketplace caído           |
| D22 | Dom 1 nov  | Convergencia; E2E Playwright del flujo completo                                                 | **H3**                                 |

### Semana 4 · Cierre y calidad

| Día | Fecha     | Trabajo                                                                   | Entregable                |
| --- | --------- | ------------------------------------------------------------------------- | ------------------------- |
| D23 | Lun 2 nov | Spec + impl. 016 reportes y panel administrativo                          | Reportes con datos reales |
| D24 | Mar 3 nov | Spec 017 + impl. PWA, consulta de auditoría, logs, errores                | App instalable            |
| D25 | Mié 4 nov | Hardening: permisos por endpoint, documentos sensibles, rate limiting     | Pruebas de seguridad      |
| D26 | Jue 5 nov | **Congelamiento de funcionalidades.** Carga k6 y concurrencia final       | Informe de carga          |
| D27 | Vie 6 nov | Piloto real con comerciante, repartidor y clientes                        | Bugs priorizados          |
| D28 | Sáb 7 nov | Corregir bugs, dominio final, datos reales, respaldo BD                   | Cero bugs críticos        |
| D29 | Dom 8 nov | Documentación, manual de usuario, evidencias, guion de demo, prueba final | **H4**                    |

## 7. Reglas de trabajo con el agente

- **Sin spec no hay código.**
- **Una rama por spec** (`NNN-nombre`).
- **La spec manda:** si aparece algo no previsto, se detiene, se actualiza spec/plan y se continúa.
- **Implementar por fases:** el agente se detiene al final de cada fase de `tasks.md` para revisión.
- **Revisar cada diff** que toque autenticación, permisos, inventario, pagos o estados.
- **Las pruebas no se debilitan** para que pasen.
- **Nada de secretos en el repo:** `.env` ignorado, `.env.example` documentado.
- **Migraciones solo con Supabase CLI** en `supabase/migrations`.
- **Commits convencionales** con número de spec: `feat(004): reserva atómica de stock`.
- **Contexto corto:** una conversación de Claude Code por spec; al empezar, leer constitución, spec y plan.
- **Un chat de guía por semana** con resumen de traspaso al cerrar cada semana.

## 8. Pruebas en el tiempo

| Tipo             | Herramienta                       | Desde     | Cubre                                                       |
| ---------------- | --------------------------------- | --------- | ----------------------------------------------------------- |
| Unitarias        | Vitest                            | D3        | Reglas de negocio, máquinas de estado, totales, tolerancias |
| Integración      | Vitest + Supertest + BD de prueba | D3        | Endpoints con permisos y persistencia                       |
| Concurrencia     | Script de peticiones paralelas    | D7 y D13  | RB-03 sobreventa; RB-04 doble reserva                       |
| E2E              | Playwright (perfil móvil)         | D15 y D22 | Flujo completo con todos los roles                          |
| Seguridad básica | Pruebas de permisos + revisión    | D25       | Accesos cruzados, documentos privados                       |
| Carga            | k6                                | D26       | Catálogo y creación de pedidos concurrentes                 |
| Aceptación real  | Piloto                            | D27       | Uso por personas reales en celulares                        |
| Final            | Checklist sección 15 de la ficha  | D29       | Criterio de "proyecto funcional" en producción              |

## 9. Riesgos

| Riesgo                                     | Impacto | Mitigación                                                                 |
| ------------------------------------------ | ------- | -------------------------------------------------------------------------- |
| Atraso acumulado                           | Alto    | Domingos de convergencia; recortar prioridad Media; congelamiento el 5 nov |
| Código que no cumple la spec               | Alto    | `analyze` antes de implementar, implementación por fases, converge         |
| Backend gratuito que se duerme             | Medio   | Medirlo en D1; plan de pago mínimo antes del piloto (D27)                  |
| Límites / uso comercial de tiers gratuitos | Medio   | Revisar términos antes del lanzamiento; presupuestar plan mínimo           |
| Fraude o error en pago directo             | Alto    | RB-06/07/08, QR aprobado, límites para repartidores nuevos, auditoría      |
| Costo de la IA                             | Bajo    | Límite de gasto, tope por usuario, caché de respuestas                     |
| Datos personales de repartidores           | Alto    | Buckets privados, URLs firmadas, acceso solo admin                         |
| Pérdida de contexto entre sesiones         | Medio   | CLAUDE.md, constitución, specs y estos `.md` en el repo                    |

> **Regla de oro:** cada día termina con algo que funciona en la URL pública. Si no se puede mostrar desde un
> celular, todavía no está terminado.
