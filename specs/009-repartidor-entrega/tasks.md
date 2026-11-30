# Tareas: Repartidor, recojo con liquidación y entrega con PIN

Modo EXPRESS: una sola corrida, sin paradas por bloque. `[x]` = hecha.

## Fase 1 — Contratos compartidos

- [x] T001 `@mercado/shared`: `RECOGIDO`, códigos de error (`PEDIDO_YA_ASIGNADO`, `LIMITE_ENTREGAS_ACTIVAS`,
      `PIN_INCORRECTO`, `ENTREGA_BLOQUEADA`, `ENTREGA_NO_LISTA`), 8 acciones de auditoría, esquemas y tipos de entrega,
      constantes
- [x] T002 Auditoría: `DETALLES_POR_ACCION` de las 8 acciones nuevas

## Fase 2 — Base de datos

- [x] T003 Esquema Drizzle (columnas, `settlements`, CHECK) y migración generada
- [x] T004 Migración a mano: trigger de PIN, relleno, 5 funciones SQL, `cambiar_estado_subpedido` v3, privilegios
- [x] T005 Traducción de errores de las funciones nuevas

## Fase 3 — Dominio, aplicación y API

- [x] T006 Dominio: transiciones sin `ENTREGAR` del comerciante, estado derivado, reglas de entrega + unitarias
- [x] T007 Repositorio de entregas, casos de uso y controladores del repartidor
- [x] T008 Admin: resumen, liberar, desbloquear (+ totales de `payments`)
- [x] T009 PIN en el detalle del cliente y `settledCents` en el subpedido del comerciante; quitar `deliver`
- [x] T010 Configuración `REPARTIDOR_MAX_ACTIVOS`

## Fase 4 — Pruebas de integración

- [x] T011 Las 4 pruebas pedidas (`entrega-repartidor.e2e-spec.ts`)
- [x] T012 Ajustar las pruebas existentes afectadas (matriz de permisos, 62→70, `ENTREGAR`)

## Fase 5 — Web

- [x] T013 Cliente API y menú del repartidor
- [x] T014 Pantallas: disponibles, mis entregas, detalle con recoger/entregar
- [x] T015 Admin "Resumen"; PIN del cliente; comerciante (sin Entregar, "Recogido · pagado")
- [x] T016 e2e web del camino feliz

## Fase 6 — Cierre

- [x] T018 Dirección y referencia de entrega (obligatoria, 5–200; en la misma migración)
- [x] T017 lint, typecheck, build, suite completa; commit y push; checklist de despliegue

## Fase 7 — Despliegue (producción)

- [x] T019 Migración de la 009 aplicada con `supabase db push`
- [x] T020 API desplegada en Render (a82f6ce, Live)
- [x] T021 Web desplegada en Vercel (Ready)
- [x] T022 Prueba de humo en producción: pedido con pago Sandbox, toma, recojo, entrega con PIN y resumen admin
      (capturas en `docs/evidencias/009-produccion/`)
