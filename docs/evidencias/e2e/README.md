# Evidencia del criterio 6: pruebas E2E (Playwright)

Ejecución **local** del 2026-12-01 de las **20 pruebas** de navegador (móvil, 375 px) de [`apps/web/e2e/`](../../../apps/web/e2e/):
**20 pasadas, 0 falladas**. Los E2E no corren en GitHub Actions todavía (queda como mejora).

| Archivo                                                                    | Qué es                                                                                                                                |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| [`resumen-playwright.txt`](resumen-playwright.txt)                         | Lista de las 20 pruebas pasadas (reporter `list`)                                                                                     |
| [`reporte-playwright-desarrollo.html`](reporte-playwright-desarrollo.html) | Reporte HTML de `playwright.config.ts`: 13 pruebas (auth, mercado, compra multivendedor, pedido en 3 toques, respuesta lenta, imagen) |
| [`reporte-playwright-pagos.html`](reporte-playwright-pagos.html)           | Reporte HTML de `playwright.pagos.config.ts`: 7 pruebas (pago con Mercado Pago simulado y entrega del repartidor)                     |

Los `.html` son autocontenidos: se abren con el navegador (doble clic).

## Cómo se ejecutó

```powershell
pnpm dev:infra:up; pnpm dev:db:migrate; pnpm dev:seed-admin
$env:MP_MODO = 'deshabilitado'; pnpm dev          # web y API de desarrollo
cd apps\web
pnpm exec playwright test --reporter=list,html    # 13 pruebas
pnpm test:infra:up                                # (raíz) PostgreSQL y Redis de pruebas
pnpm test:web:e2e:pagos                           # 7 pruebas; levanta su propia API y web
```

## Dos ajustes que hubo que hacer antes de que pasaran (honestidad de la evidencia)

1. **Pruebas desactualizadas por el dashboard (spec 010).** Cuatro pruebas esperaban que, tras iniciar sesión, el admin
   aterrizara en `/admin/usuarios`; desde la spec 010 el inicio del admin es `/admin` (dashboard). Se actualizó la
   aserción a `/admin` y, en la prueba de alta de usuarios (`auth.spec.ts`), se añadió el clic en «Usuarios». No se
   debilitó ni se saltó ninguna comprobación.
2. **Pago deshabilitado en la API de desarrollo.** El `.env` local tenía `MP_MODO=sandbox`, y cuatro pruebas de pedidos
   terminaban en el checkout de Mercado Pago real; el escenario de `playwright.config.ts` exige `MP_MODO=deshabilitado`
   (el pago se prueba con la otra configuración).

La primera pasada (antes de esos ajustes) dio 3 pasadas, 7 falladas y 3 sin ejecutar, por esas dos causas; no hubo
fallos por el límite de logins.
