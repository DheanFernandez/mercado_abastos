# ADR-002: Monolito modular y arquitectura limpia

- **Estado:** Aceptado
- **Fecha:** 2026-10-10
- **Relacionado con:** Constitución, Principios II, III y VIII

## Contexto

El sistema abarca 29 módulos funcionales (ficha maestra, sección 4) con reglas que cruzan contextos:
un pedido reserva stock, asigna un repartidor, registra un pago y escribe auditoría. El equipo es de una
persona, el plazo es de un mes y la carga del piloto es baja. A la vez, el docente pide una arquitectura
que pueda escalar y evolucionar sin reconstruirse.

## Decisión

Un **único backend desplegable (NestJS)** dividido en módulos por contexto de negocio:
`auth`, `market`, `catalog`, `inventory`, `orders`, `couriers`, `payments`, `delivery`, `incidents`,
`notifications`, `ai`, `reports`, `audit`.

Cada módulo aplica **arquitectura limpia**:

```
apps/api/src/modules/<modulo>/
├── domain/          # Reglas puras y máquinas de estado. Sin NestJS, ORM, BD ni Redis.
├── application/     # Casos de uso y puertos (interfaces).
├── infrastructure/  # Implementaciones de los puertos: PostgreSQL, Redis, Storage, IA.
└── presentation/    # Controladores, gateways WebSocket, DTOs.
```

Reglas:

- Las dependencias apuntan hacia adentro: presentation → application → domain.
- Un módulo nunca lee ni escribe tablas de otro módulo. Se comunica mediante el servicio público que
  exporta (`exports` de NestJS) o mediante eventos.
- Las dependencias entre módulos son explícitas y sin ciclos.

## Alternativas consideradas

- **Microservicios desde el inicio.** Se descartaron _por ahora_ por estos motivos:
  - multiplican despliegues, pipelines, configuración y costos (cada servicio necesitaría su instancia);
  - convierten transacciones locales (reservar stock + crear pedido) en consistencia distribuida
    (sagas, outbox), que es difícil de probar en 30 días;
  - suman latencia de red y nuevos modos de fallo sin beneficio a la escala del piloto;
  - un solo desarrollador no puede operar ni observar bien N servicios.
- **Monolito por capas tradicional** (controllers/services/repositories globales): es simple, pero
  mezcla contextos, favorece que cualquier servicio toque cualquier tabla y hace imposible extraer
  partes después.
- **Arquitectura hexagonal completa con CQRS/event sourcing:** demasiada ceremonia para el plazo y el
  dominio.

## Consecuencias

- ✅ Un solo despliegue, transacciones locales en PostgreSQL y depuración sencilla.
- ✅ Las reglas RB viven en `domain` y se prueban con Vitest sin base de datos.
- ✅ Los límites entre módulos son claros y se pueden revisar en cada PR.
- ⚠ Hace falta disciplina para no saltarse los límites. Mitigación: el "Constitution Check" del plan, la
  revisión de diffs y, más adelante, una regla de lint sobre imports entre módulos.
- ⚠ Escribir puertos y adaptadores cuesta algo más de código al principio.

### Cómo extraer un módulo después

Los candidatos naturales son `notifications` y `ai`, que ya trabajan con colas y no forman parte del camino
crítico. Pasos:

1. Confirmar con métricas que hace falta (carga, despliegue independiente, costo).
2. El módulo ya expone un servicio público o eventos. Se sustituye su implementación en proceso por un
   adaptador remoto (HTTP o cola BullMQ) que cumple el mismo puerto; los consumidores no cambian.
3. Sus tablas, que ya solo usa ese módulo, se mueven a su propio esquema o base de datos.
4. Se despliega como servicio aparte con su propia CI. Los eventos que antes eran internos viajan por
   Redis/BullMQ.
5. Se documenta en un nuevo ADR que reemplaza parcialmente a este.
