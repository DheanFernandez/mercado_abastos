# Quickstart: validar la spec 002

Guía para comprobar de extremo a extremo que la funcionalidad cumple la [spec](spec.md). Los detalles de
endpoints y datos están en [contracts/openapi.yaml](contracts/openapi.yaml) y [data-model.md](data-model.md).

## 1. Preparación (local)

```powershell
pnpm install
pnpm dev                                   # PostgreSQL y Redis en Docker, shared + web (3000) + api (4000)
pnpm --filter api db:migrate-local         # aplica supabase/migrations, incluida la de esta spec
pnpm --filter api db:seed-admin-local      # admin inicial (spec 001)
pnpm dev:seed-market                       # 10 sectores, 200 puestos y 5 comerciantes (R13, credenciales en docs/despliegue.md §0)
```

Con la semilla del mercado cargada ya existen "Carnes" y "Verduras": en los pasos 1 y 2 del §3 usa otros
nombres (p. ej. "Embutidos" y "Hierbas") o una BD sin esa semilla.

Comprueba `GET http://localhost:4000/health/ready` → 200.

## 2. Pruebas automáticas

```powershell
pnpm test                                  # unitarias: estado del puesto, horario, asociación, abiertaEfectiva
pnpm test:infra:up                         # PostgreSQL y Redis de prueba en Docker
pnpm test:e2e                              # integración: caminos críticos, matriz 403, RB-01, FR-016, concurrencia
pnpm test:web:e2e                          # Playwright 375 px: admin crea y asocia; comerciante edita y abre
pnpm lint; pnpm build
```

Resultado esperado: todo en verde; las pruebas `"RB-01 …"` cubren las 4 operaciones con id de `/me/stalls/{id}…` y el listado.

## 3. Recorrido manual en un celular (375 px)

| #   | Quién       | Pasos                                                                                         | Resultado esperado                                                                                   |
| --- | ----------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | Admin       | Sectores → crear "Carnes" y "Verduras"; crear "carnes" otra vez                               | El segundo se rechaza: nombre en uso                                                                 |
| 2   | Admin       | Puestos → nuevo: código `c-01`, Carnes, número `12`; repetir con `C-01`                       | Se guarda como `C-01` INACTIVO, tienda "Puesto C-01" cerrada; el repetido se rechaza                 |
| 3   | Admin       | Intentar pasar `C-01` a ACTIVO                                                                | Rechazado: el puesto no tiene comerciante                                                            |
| 4   | Admin       | Asociar comerciante → crear uno nuevo (alta de la 001) y asociarlo; pasar a ACTIVO            | Puesto ACTIVO con comerciante; enlace de activación en `apps/api/.correos/`                          |
| 5   | Comerciante | Activar la cuenta, abrir "Mi puesto"                                                          | Entra directo a `C-01` (único puesto)                                                                |
| 6   | Comerciante | Editar nombre, descripción y horario (lunes 06:00–14:00, domingo cerrado); probar 14:00–06:00 | Se guarda; el horario invertido se rechaza indicando el día                                          |
| 7   | Comerciante | Abrir la tienda                                                                               | "Abierta"                                                                                            |
| 8   | Admin       | Plano → filtro Carnes                                                                         | `C-01` ACTIVO, abierta, con su comerciante                                                           |
| 9   | Admin       | Suspender la cuenta del comerciante (001) y volver al plano                                   | Tienda no cuenta como abierta: "comerciante suspendido"; reactivar → vuelve a abierta sin tocar nada |
| 10  | Admin       | Cambiar el rol del comerciante a repartidor                                                   | Rechazado: primero debe quitarse de sus puestos (FR-016)                                             |
| 10b | Admin       | Reasignar otro puesto con la tienda abierta a otro comerciante, con motivo                    | Tienda cerrada; el puesto conserva su estado                                                         |
| 11  | Admin       | Quitar el comerciante de `C-01` con motivo                                                    | Puesto INACTIVO, tienda cerrada; historial con la asociación cerrada                                 |
| 12  | Comerciante | Recargar `/mi-puesto/<id de C-01>`                                                            | Acceso denegado (403)                                                                                |
| 13  | Admin       | Suspender `C-01` sin motivo y con motivo                                                      | Sin motivo se rechaza; con motivo queda SUSPENDIDO                                                   |

En cada pantalla: sin desplazamiento horizontal a 360, 375 y 412 px (SC-009).

## 4. RB-01 a mano (opcional)

Con dos comerciantes A y B (la semilla crea A; crea B desde el admin y asócialo a otro puesto), usa el
token de A contra el id del puesto de B y contra un UUID aleatorio:

```powershell
$h = @{ Authorization = "Bearer $tokenA" }
Invoke-WebRequest -Method Get -Uri "http://localhost:4000/api/v1/me/stalls/$puestoB" -Headers $h -SkipHttpErrorCheck
Invoke-WebRequest -Method Get -Uri "http://localhost:4000/api/v1/me/stalls/$([guid]::NewGuid())" -Headers $h -SkipHttpErrorCheck
```

(`-SkipHttpErrorCheck` requiere PowerShell 7; en 5.1 usa `try { … } catch { $_.Exception.Response }`.)

Esperado: ambas 403 con el mismo cuerpo, y dos registros `ACCESO_DENEGADO` con `causa: PUESTO_AJENO` en
`audit_log`.

## 5. Producción (evidencia)

Tras el merge y el despliegue: `supabase db push`, repetir los pasos 1–12 en la URL pública desde un
celular real y registrar el resultado en `docs/evidencias/002.md`.
