# ADR-005: Despliegue y escalabilidad

- **Estado:** Aceptado
- **Fecha:** 2026-10-10
- **Relacionado con:** Constitución, Principio VI y "Restricciones tecnológicas"; ficha maestra §14

## Contexto

La V1 debe estar accesible al público desde el día 1 y ser demostrable desde celulares reales. La demanda
inicial es baja (piloto universitario) y el presupuesto, mínimo: solo están previstos el dominio y la IA.
Aun así, la arquitectura debe poder escalar sin reconstruirse.

> **Principio económico (ficha §14):** no se dimensiona ni se paga infraestructura para cientos o miles
> de usuarios antes de necesitarla.

## Decisión

| Pieza                    | Servicio             | Plan inicial                                                 |
| ------------------------ | -------------------- | ------------------------------------------------------------ |
| Web (Next.js PWA)        | Vercel               | Gratuito                                                     |
| API (NestJS)             | Render (web service) | Gratuito en desarrollo; plan mínimo de pago antes del piloto |
| BD + Storage             | Supabase             | Free                                                         |
| Redis                    | Upstash              | Gratuito                                                     |
| Dominio, DNS, HTTPS, CDN | Cloudflare           | Dominio pagado; el resto gratuito                            |
| CI                       | GitHub Actions       | Lint, build y test en cada push/PR a `main`                  |

Despliegue continuo desde `main`: Vercel y Render se redespliegan al fusionar; las migraciones se
aplican con Supabase CLI.

### Backend sin estado

- La autenticación usa JWT; no hay sesiones ni cachés de usuario en memoria del proceso.
- El estado compartido entre instancias vive en PostgreSQL (verdad) o en Redis (reservas, colas,
  rate limiting, pub/sub de WebSocket).
- Las conexiones a PostgreSQL pasan por el pooler de Supabase.
- El trabajo pesado (notificaciones, IA, expiraciones) va a colas BullMQ.
- Resultado: escalar es aumentar el número de instancias en Render, sin cambiar código.

### Límites conocidos de los planes gratuitos

Los valores son orientativos y deben revisarse en D1 y antes del piloto, porque los proveedores los
cambian.

| Servicio        | Límite relevante                                                                                                                                 | Riesgo                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Render Free     | La instancia se duerme tras ~15 min sin tráfico; arranque en frío de decenas de segundos; horas mensuales limitadas                              | La primera petición del día es muy lenta y el WebSocket se corta             |
| Supabase Free   | BD y Storage con cupo pequeño (cientos de MB / ~1 GB); el proyecto se pausa tras ~1 semana de inactividad; sin backups gestionados con retención | Pausa o falta de espacio; pérdida de datos sin respaldo propio               |
| Upstash Free    | Cupo de comandos diarios y tamaño de BD limitados                                                                                                | Los workers BullMQ consultan Redis de forma continua y pueden agotar el cupo |
| Vercel Hobby    | Pensado para uso no comercial; límites de ancho de banda y de ejecución                                                                          | Términos de uso si el piloto se vuelve comercial                             |
| Cloudflare Free | Suficiente para DNS, TLS y CDN                                                                                                                   | Bajo                                                                         |

### Cuándo pasar a pago

| Disparador                                                                   | Acción                                                                           |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| El arranque en frío de Render afecta la demo o el piloto (medido en D1)      | Plan mínimo de pago en Render **antes de D27 (piloto real)**                     |
| Se agota el cupo de comandos de Upstash, o BullMQ necesita sondeo continuo   | Plan de pago por uso en Upstash, o ajustar el intervalo de sondeo de los workers |
| La BD o el Storage superan ~70 % del cupo, o hacen falta backups automáticos | Supabase Pro                                                                     |
| p95 de la API > 500 ms con CPU alta de forma sostenida (medido con k6, D26)  | Instancia más grande o segunda instancia en Render                               |
| Uso comercial real del piloto                                                | Revisar términos; Vercel Pro si aplica                                           |

Cada cambio de plan se registra en `docs/evidencias/` con la métrica que lo justificó.

## Alternativas consideradas

- **VPS propio (Docker en una VM):** es más barato a escala y da control total, pero exige operar el
  sistema operativo, TLS, backups y monitoreo, tiempo que no hay en 30 días.
- **Todo en un proveedor (por ejemplo, Railway o Fly.io para web, api y Redis):** simplifica la
  facturación, pero sin plan gratuito suficiente o con menos integración para Next.js.
- **Serverless para la API (Vercel Functions / Lambda):** no encaja con WebSocket persistente ni con
  workers BullMQ de larga duración.
- **Kubernetes:** desproporcionado para la escala del piloto.

## Consecuencias

- ✅ Costo casi nulo hasta el piloto; URL pública desde el primer día.
- ✅ La escalabilidad horizontal depende de la configuración, no del código.
- ⚠ Hay que medir el arranque en frío y los cupos desde D1; tenerlo en cuenta en el presupuesto.
- ⚠ Hacen falta respaldos manuales de la BD (`pg_dump`) mientras se use Supabase Free (D28).
- ⚠ Varios proveedores implican varias cuentas y secretos; todos en variables de entorno, nunca en el repo.
