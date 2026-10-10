# ADR-001: Stack tecnológico

- **Estado:** Aceptado
- **Fecha:** 2026-10-10
- **Relacionado con:** Constitución, sección "Restricciones tecnológicas"

## Contexto

Hay que construir en 30 días, con un solo desarrollador apoyado por Claude Code, un marketplace
multivendedor desplegado, probado y utilizable desde celulares reales. Condiciones:

- Web responsive/PWA, sin apps nativas.
- Reglas de negocio con transacciones y concurrencia: sin sobreventa (RB-03) y sin doble asignación de
  repartidor (RB-04).
- Tiempo real para los estados del pedido y del repartidor.
- Costo cercano a cero durante el piloto, con una ruta clara para escalar.
- Un solo lenguaje en todo el sistema, para reducir el cambio de contexto y compartir tipos.

## Decisión

| Elemento                 | Elección                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------- |
| Lenguaje                 | TypeScript en modo estricto en todos los paquetes                                      |
| Runtime y monorepo       | Node.js 24, pnpm 11 con workspaces (`apps/web`, `apps/api`, `packages/shared`)         |
| Frontend                 | Next.js 16 (App Router) + Tailwind CSS, como PWA                                       |
| Backend                  | NestJS 12 (módulos, inyección de dependencias, guards, WebSocket, OpenAPI)             |
| Base de datos y archivos | PostgreSQL y Storage en Supabase; migraciones con Supabase CLI                         |
| Caché y colas            | Redis en Upstash, con BullMQ                                                           |
| Calidad                  | Vitest, Supertest, Playwright (perfil móvil), k6; oxlint (api), ESLint (web), Prettier |
| Borde y despliegue       | Cloudflare; Vercel (web); Render (api); CI en GitHub Actions                           |
| Pagos V1                 | Yape/Plin directos al repartidor, sin pasarela                                         |

## Alternativas consideradas

- **Backend en Python (FastAPI/Django) o Java (Spring):** son maduros, pero obligan a usar dos lenguajes
  y a duplicar los tipos entre front y back. Se descartaron por el plazo.
- **Usar solo Next.js (route handlers / server actions) como backend:** reduce piezas, pero mezcla la
  interfaz con las reglas de negocio, complica los workers y WebSocket persistentes, y no ofrece la
  estructura modular que exige la constitución.
- **Supabase como backend (RLS + llamadas directas desde el cliente):** es rápido de montar, pero
  contradice el Principio III (el backend como única puerta) y deja reglas críticas repartidas entre
  políticas SQL y el cliente.
- **MongoDB / Firebase:** es más difícil garantizar transacciones y restricciones como
  `CHECK (disponible >= 0)` frente a la concurrencia.
- **App nativa (React Native/Flutter):** está fuera del alcance de la V1. Una PWA cubre el uso móvil.

## Consecuencias

- ✅ Un solo lenguaje y tipos/esquemas compartidos vía `@mercado/shared`.
- ✅ NestJS facilita la modularidad, los guards por rol, OpenAPI y WebSocket sin configuración extra.
- ✅ Todo el stack tiene plan gratuito durante el piloto.
- ⚠ Next.js 16 y NestJS 12 son versiones recientes y el agente puede no conocer sus cambios. Hay que
  consultar la documentación incluida (`apps/web/AGENTS.md`).
- ⚠ Dependemos de varios proveedores gestionados. Mitigación: adaptadores (Principio X) y
  PostgreSQL estándar, que se puede migrar.
- Cambiar cualquier elemento de la tabla requiere un ADR nuevo y una enmienda MINOR de la constitución.
