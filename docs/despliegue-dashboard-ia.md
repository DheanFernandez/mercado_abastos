# Checklist de despliegue: dashboard del admin e IA (asistente de compras)

> Sin migraciones y sin variables obligatorias nuevas: la API arranca igual sin `GEMINI_API_KEY` (el asistente queda oculto).
> Render redespliega **solo** al fusionar a `main`; esta lista pide el **Manual Deploy** al final por seguridad.

## Orden

1. **Variables en Render** (servicio `mercado-api` → Environment). `render.yaml` declara `GEMINI_API_KEY` con `sync: false`, así que
   **hay que cargarla a mano**:

   | Variable         | Valor                                      | Secreto | Notas                                                                             |
   | ---------------- | ------------------------------------------ | :-----: | --------------------------------------------------------------------------------- |
   | `GEMINI_API_KEY` | clave de Google AI Studio                  | **sí**  | Opcional. Sin ella `POST /api/v1/ai/asistente` responde 503 y el botón no aparece |
   | `GEMINI_MODEL`   | _(vacío)_ o p. ej. `gemini-3.5-flash-lite` |   no    | Opcional; por defecto `gemini-flash-latest`                                       |

   Aprovecha para **corregir `MP_NOTIFICATION_URL`** si no incluye `/api/v1`:
   `https://<api>.onrender.com/api/v1/payments/webhook` (la misma que el panel de Mercado Pago).
   Vercel: **ninguna variable nueva**.

2. **Fusionar la PR a `main`** (CI en verde). Vercel despliega la web sola.
3. **Render → Manual Deploy → Deploy latest commit** (o esperar el auto-deploy si está activo). Comprobar `GET /health/ready`.

## Verificación manual

- Admin: entrar → aterriza en `/admin` (Inicio): tarjetas KPI, gráficos, botones "Últimos 7 / 30 días", enlace al Resumen operativo.
- Cliente (con `GEMINI_API_KEY`): en `/` aparece "✨ Asistente IA"; pedir "ceviche para 4 personas" → explicación + productos → "Agregar todo".
- Cliente (sin `GEMINI_API_KEY`): el botón no aparece; `POST /api/v1/ai/asistente` → 503.
- Límite: más de 10 consultas por minuto de un mismo usuario → 429.

## Rollback

Redeploy del commit anterior en Render y Vercel. No hay migraciones que revertir.
