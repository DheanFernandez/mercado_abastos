# Quickstart: validar 001-auth-usuarios

Guía para comprobar de punta a punta que la funcionalidad cumple la spec. Contratos en
[contracts/openapi.yaml](contracts/openapi.yaml); tablas en [data-model.md](data-model.md).

## Requisitos previos

- Node 24, pnpm 11, Docker Desktop (probado con Docker 29.8 / Compose v5.5).
- `apps/api/.env` a partir de `.env.example` con las variables nuevas de esta spec:

| Variable                                                                         | Desarrollo                            | Producción                            |
| -------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------- |
| `APP_WEB_URL`                                                                    | `http://localhost:3000`               | URL pública de la web                 |
| `EMAIL_PROVIDER`                                                                 | `console`                             | `brevo`                               |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`                                 | —                                     | Cuenta Brevo (remitente verificado)   |
| `ORIGIN_SECRET`                                                                  | opcional                              | Igual que en Vercel (≥ 32 caracteres) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PHONE`, `SEED_ADMIN_PASSWORD` | valores de prueba                     | Solo al ejecutar la semilla           |
| `AUTH_*` (TTL, inactividad, bloqueo, límites)                                    | valores por defecto (research R2, R5) | ídem                                  |

- `apps/web/.env.local`: `API_ORIGIN=http://localhost:4000` (y `ORIGIN_SECRET` si se definió en la API).

## 1. Pruebas automáticas

```powershell
pnpm install
pnpm test                         # unitarias: reglas FR/RB del dominio auth y audit
pnpm test:infra:up                # PostgreSQL 17 + Redis 7 en Docker (docker-compose.test.yml)
pnpm --filter api test:e2e        # integración contra BD y Redis reales
pnpm test:infra:down
```

Resultado esperado: todo en verde, incluidas las pruebas con nombre de requisito, como
`FR-010 ...`, `FR-016 ...`, `FR-036 ...` y `RB-12 ...`, y la matriz de permisos (SC-003).

## 2. Entorno local

```powershell
pnpm test:infra:up                # o usar Supabase/Upstash de desarrollo
supabase migration up             # o: el script de pruebas aplica las migraciones a la BD de Docker
pnpm db:seed-admin               # crea el admin inicial (idempotente; variables SEED_ADMIN_*)
pnpm dev                          # web :3000 (rewrite /api → :4000) + api :4000
```

Swagger: `http://localhost:4000/api/docs`.

## 3. Escenarios manuales (celular o DevTools a 360 px)

| #   | Escenario                                                                                 | Resultado esperado                                                                                                                                          | Spec                           |
| --- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1   | Registrarse en `/registro` con datos válidos                                              | Entra como CLIENTE, sin scroll horizontal; en DevTools la cookie `__Secure-mr_rt` es HttpOnly y del dominio de la web                                       | H1-1, FR-040                   |
| 2   | Registrarse otra vez con el mismo email en mayúsculas                                     | "Este email ya está en uso"                                                                                                                                 | H1-2                           |
| 3   | Login con email inexistente y luego con contraseña incorrecta                             | Mismo mensaje en ambos                                                                                                                                      | H1-6, SC-006                   |
| 4   | 5 contraseñas incorrectas y una correcta                                                  | La sexta se rechaza ("espera 15 minutos")                                                                                                                   | H1-7                           |
| 5   | Recargar la página con sesión iniciada                                                    | La sesión se mantiene (refresh por cookie); el access token no está en `localStorage`                                                                       | H4                             |
| 6   | Abrir la sesión en dos navegadores y cerrar sesión en uno                                 | El otro sigue funcionando                                                                                                                                   | H4-4                           |
| 7   | Como cliente, llamar a `GET /api/v1/users` con su token (curl o Swagger)                  | 403 `ACCESO_DENEGADO`; registro `ACCESO_DENEGADO` en `audit_log`                                                                                            | H2-1, FR-032                   |
| 8   | Como admin, crear un comerciante                                                          | Estado PENDIENTE_ACTIVACION; el correo se guarda en `apps/api/.correos/<fecha>-activacion.txt` con el enlace `/activar#t=...` (el log de la API lo redacta) | H5-3                           |
| 9   | Abrir el enlace y definir contraseña                                                      | Cuenta ACTIVA y sesión iniciada; reutilizar el enlace falla                                                                                                 | H5-6, H5-7                     |
| 10  | Corregir el email de un pendiente; luego intentar corregir el de uno activo               | Nuevo enlace al email nuevo; el segundo responde `EMAIL_NO_EDITABLE`                                                                                        | H5-10, H5-11                   |
| 11  | Con el comerciante conectado, suspenderlo desde el admin con motivo                       | Su siguiente acción recibe 401 y no puede volver a entrar ("cuenta suspendida")                                                                             | H6-1, H6-2, SC-005             |
| 12  | El admin intenta suspenderse a sí mismo o cambiar su rol                                  | `OPERACION_NO_PERMITIDA`                                                                                                                                    | H6-4, FR-024                   |
| 13  | "Olvidé mi contraseña" con un email registrado y con otro no registrado                   | Mismo mensaje (202); solo el registrado recibe correo, que envía el worker unos instantes después                                                           | H7-1, H7-2                     |
| 14  | Pedir dos enlaces y usar el primero; usar el segundo                                      | El primero falla; el segundo funciona y cierra la sesión del otro navegador                                                                                 | H7-3, H7-5                     |
| 15  | Cambiar la contraseña desde `/perfil`                                                     | La sesión actual sigue; la del otro navegador se cierra                                                                                                     | H8-4                           |
| 16  | En SQL: `UPDATE audit_log SET action = 'X'` y `DELETE FROM audit_log`                     | Ambos fallan con "audit_log es de solo inserción"                                                                                                           | H3-3, FR-036                   |
| 17  | Revisar `audit_log` y los logs tras los pasos anteriores                                  | Un registro por acción con actor, acción, fecha, entidad, IP y resultado; ninguna contraseña ni token                                                       | FR-034, FR-035, FR-037, SC-008 |
| 18  | Parar Redis (`docker stop`) y repetir login, una petición autenticada y 5 fallos de login | Todo sigue funcionando (más lento); el bloqueo por email se mantiene; solo "Olvidé mi contraseña" responde 503                                              | Principio V, R5                |

## 4. Producción (tras el merge)

1. Configurar las variables nuevas en Render (`render.yaml`, `sync: false`) y en Vercel
   (`API_ORIGIN`, `ORIGIN_SECRET`).
2. `supabase db push` y `pnpm db:seed-admin` con las variables del admin (ver
   [docs/despliegue.md](../../docs/despliegue.md), "Admin inicial en Supabase").
3. Repetir los escenarios 1, 5, 8, 9, 11 y 13 desde un iPhone (Safari) y un Android.
4. Comprobar que las respuestas de `/api/v1` llegan con `Cache-Control: no-store` y que Vercel no las
   cachea (cabecera `x-vercel-cache` distinta de `HIT`).
5. Comprobar en `audit_log` que la IP registrada es la del celular, no la de Vercel.
6. Registrar la evidencia en `docs/evidencias/001.md`.
