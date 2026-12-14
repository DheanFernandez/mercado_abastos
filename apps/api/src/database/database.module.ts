import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import * as schema from './schema/index.js';
import { TRANSACCIONES, type Transacciones } from './transaction.js';

/** Cliente postgres.js (pool de conexiones). Úsalo solo para cerrar o para SQL de bajo nivel. */
export const PG_CLIENT = Symbol('PG_CLIENT');
/** Instancia de Drizzle. Es lo que inyectan los repositorios de `infrastructure`. */
export const DATABASE = Symbol('DATABASE');

export type Database = PostgresJsDatabase<typeof schema>;

@Global()
@Module({
  providers: [
    {
      provide: PG_CLIENT,
      inject: [APP_CONFIG],
      // postgres.js no abre conexiones hasta la primera consulta.
      useFactory: (config: AppConfig): Sql =>
        postgres(config.DATABASE_URL, {
          // DB_POOL_MAX: 10 por defecto (igual que antes); configurable para el cluster de carga local.
          max: config.DB_POOL_MAX,
          // Una conexión muerta (el pooler la cerró por inactividad, Render despertó) debe fallar rápido y no
          // dejar la petición colgada: se cierran las inactivas antes que el pooler, se renuevan las viejas y
          // el keep-alive TCP detecta las caídas.
          connect_timeout: config.DB_CONNECT_TIMEOUT_SECONDS,
          idle_timeout: config.DB_IDLE_TIMEOUT_SECONDS,
          max_lifetime: config.DB_MAX_LIFETIME_SECONDS,
          keep_alive: config.DB_KEEP_ALIVE_SECONDS,
          ...(config.DB_STATEMENT_TIMEOUT_MS > 0 && {
            connection: { statement_timeout: config.DB_STATEMENT_TIMEOUT_MS },
          }),
          onnotice: () => {},
        }),
    },
    {
      provide: DATABASE,
      inject: [PG_CLIENT],
      useFactory: (client: Sql): Database => drizzle({ client, schema }),
    },
    {
      provide: TRANSACCIONES,
      inject: [DATABASE],
      useFactory: (db: Database): Transacciones => ({
        ejecutar: (trabajo) => db.transaction(trabajo),
      }),
    },
  ],
  exports: [PG_CLIENT, DATABASE, TRANSACCIONES],
})
export class DatabaseModule implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseModule.name);

  constructor(@Inject(PG_CLIENT) private readonly client: Sql) {}

  async onApplicationShutdown(): Promise<void> {
    await this.client.end({ timeout: 5 });
    this.logger.log('Conexiones a PostgreSQL cerradas');
  }
}
