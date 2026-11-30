# Spec 010 — Dashboard del admin y asistente de compras con IA

Dos funciones sin migraciones ni tablas propias (PR #21). El contrato de sus rutas está en
[`contracts/openapi.yaml`](contracts/openapi.yaml); `apps/api/test/rutas-declaradas.e2e-spec.ts` lo lee igual que los de
las demás specs.

- **Dashboard** (`GET /admin/dashboard`, solo ADMIN, solo lectura): ventas por día, pedidos por estado, top 5 productos,
  top 5 puestos por monto liquidado y ganancia de repartidores (envío de los pedidos entregados). Web: `/admin`.
- **Asistente de compras** (`POST /ai/asistente`, solo CLIENTE, 10 por minuto por usuario): Gemini (`GEMINI_API_KEY`,
  opcional) propone productos del catálogo; la API descarta ids inventados y sin stock. Sin clave responde 503 y la web
  oculta el botón (`GET /ai/asistente/estado`).

Despliegue: [`docs/despliegue-dashboard-ia.md`](../../docs/despliegue-dashboard-ia.md).
