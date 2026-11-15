# Pruebas de concurrencia (RB-03, RB-04)

Las pruebas de concurrencia corren contra el PostgreSQL y el Redis reales del Docker de pruebas
(`pnpm test:infra:up`), sin dobles de base de datos. Viven junto a las de integración de la API porque
arrancan la aplicación completa:

| Regla | Archivo                                                                                                  | Qué comprueba                                                                                                                                                                 |
| ----- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RB-03 | [`apps/api/test/pedidos-concurrencia.e2e-spec.ts`](../../apps/api/test/pedidos-concurrencia.e2e-spec.ts) | 20 peticiones sobre stock 5 → 5 éxitos y 15 `STOCK_INSUFICIENTE`; por kilo; sin interbloqueos (A,B / B,A); todo o nada; cancelar y rechazar a la vez; mezcla con semilla fija |
| RB-03 | [`apps/api/test/pedidos-idempotencia.e2e-spec.ts`](../../apps/api/test/pedidos-idempotencia.e2e-spec.ts) | 10 peticiones simultáneas con la misma `Idempotency-Key` → un pedido                                                                                                          |
| RB-04 | _pendiente (spec 008)_                                                                                   | Doble reserva de repartidor                                                                                                                                                   |

```powershell
pnpm test:infra:up
pnpm --filter api exec vitest run --config ./vitest.config.e2e.ts test/pedidos-concurrencia
```

Un solo proceso de e2e a la vez: el `globalSetup` recrea la base de datos.
