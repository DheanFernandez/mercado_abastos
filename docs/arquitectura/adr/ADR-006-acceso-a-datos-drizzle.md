# ADR-006: Acceso a datos con Drizzle ORM y postgres.js

- **Estado:** Aceptado
- **Fecha:** 2026-10-10
- **Relacionado con:** Constitución, Principios II y IV; ADR-003

## Contexto

El backend necesita acceder a PostgreSQL (Supabase) con estas condiciones:

- Tipos de TypeScript derivados del esquema, para no duplicar definiciones a mano.
- **Control total del SQL** en las operaciones críticas: la reserva atómica de stock y la asignación de
  repartidor del ADR-003 dependen de un `UPDATE ... WHERE` concreto dentro de una transacción.
- Migraciones versionadas en `supabase/migrations` y aplicadas **solo con Supabase CLI** (Principio IV).
- Conexión por el **Session pooler** de Supabase y compatibilidad con varias instancias sin estado.
- Poco peso en el arranque (Render Free) y nada de generadores binarios que compliquen la CI.

## Decisión

- **Drizzle ORM** con el driver **postgres.js** (`postgres`).
- El esquema se escribe en TypeScript dentro de `apps/api`. El punto de entrada es
  `src/database/schema/index.ts`; cada módulo define sus tablas y este archivo las reexporta. Solo el
  `infrastructure/` de cada módulo importa sus tablas (Principio II: ningún módulo toca tablas ajenas).
- **drizzle-kit solo genera** el SQL (`pnpm --filter api db:generate`):
  - `out: ../../supabase/migrations`, con `migrations.prefix: 'supabase'`, que produce archivos
    `YYYYMMDDHHmmss_nombre.sql`, el formato que espera Supabase CLI;
  - `supabase/migrations/meta/` guarda los snapshots que drizzle-kit usa para calcular la siguiente
    diferencia. Se versiona; Supabase CLI ignora todo lo que no sea `<timestamp>_*.sql`.
- **Supabase CLI aplica** las migraciones (`supabase db push` contra el proyecto remoto, o
  `supabase migration up` en local). No se usan `drizzle-kit push` ni `drizzle-kit migrate`.
- El SQL generado se revisa en el PR antes de fusionar. Las restricciones (`CHECK`, `UNIQUE`, claves
  foráneas) se declaran en el esquema o, si Drizzle no puede expresarlas, se añaden a mano en la
  migración generada.
- **Las consultas atómicas se escriben con SQL explícito** (`sql\`...\``de Drizzle) dentro de`db.transaction(...)`, y se comprueba el número de filas afectadas. Ejemplo (RB-03):

  ```ts
  await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`
      UPDATE inventario
      SET disponible = disponible - ${cantidad}, reservado = reservado + ${cantidad}
      WHERE producto_id = ${productoId} AND disponible >= ${cantidad}
      RETURNING producto_id`);
    if (rows.length === 0) throw new StockInsuficienteError(productoId); // revierte la transacción
  });
  ```

  Las consultas simples (CRUD, listados) usan el query builder tipado de Drizzle.

- Conexión: un pool de postgres.js por instancia (`max: 10`) contra `DATABASE_URL` (Session pooler,
  puerto 5432), inyectado como `DATABASE` en NestJS y cerrado al detener la API.

## Alternativas consideradas

- **Prisma:** buena experiencia y tipos fuertes, pero:
  - las migraciones viven en `prisma/migrations` con su propio formato y su propia tabla de control, que
    chocan con "solo Supabase CLI";
  - expresar `UPDATE ... WHERE disponible >= x` con conteo de filas obliga a `$executeRaw`, perdiendo los
    tipos justo donde más importan;
  - tiene un motor/generador extra (`prisma generate`) en build y CI, y en el pasado dio problemas con
    PgBouncer/poolers.
- **TypeORM:** encaja con NestJS, pero sus decoradores en las entidades mezclan dominio con persistencia
  (Principio II), la inferencia de tipos es más débil, sus migraciones automáticas son poco fiables y el
  proyecto se mantiene poco.
- **Kysely:** excelente query builder con tipos y SQL muy explícito. No tiene generador de migraciones a
  partir del esquema: habría que escribir cada migración y mantener los tipos de la BD aparte (o generarlos
  con otra herramienta). Es la segunda opción si Drizzle diera problemas.
- **postgres.js sin ORM:** control total, pero sin tipos del esquema ni migraciones generadas.

## Consecuencias

- ✅ Un solo origen del esquema (TypeScript) con tipos inferidos para los repositorios.
- ✅ Las migraciones quedan en el formato de Supabase CLI y se aplican como exige la constitución.
- ✅ El SQL crítico es explícito, revisable y se prueba en las pruebas de concurrencia.
- ✅ Dependencias ligeras, sin binarios generados; `drizzle-kit generate` no necesita conexión a la BD.
- ⚠ Drizzle sigue en versión 0.x: puede haber cambios incompatibles. Se fija la versión en el lockfile.
- ⚠ Si alguien edita a mano una migración ya aplicada, o cambia la BD fuera de las migraciones, los
  snapshots de `meta/` dejan de reflejar la realidad. Regla: las migraciones aplicadas no se editan; se
  crea una nueva.
- ⚠ Las tablas del dominio no deben exponerse fuera de `infrastructure/`. Los casos de uso trabajan con
  entidades del `domain`, y el repositorio traduce entre ambos.
