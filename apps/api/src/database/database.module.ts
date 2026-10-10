import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import * as schema from './schema/index.js';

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
          max: 10,
          connect_timeout: 10,
          idle_timeout: 30,
          onnotice: () => {},
        }),
    },
    {
      provide: DATABASE,
      inject: [PG_CLIENT],
      useFactory: (client: Sql): Database => drizzle({ client, schema }),
    },
  ],
  exports: [PG_CLIENT, DATABASE],
})
export class DatabaseModule implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseModule.name);

  constructor(@Inject(PG_CLIENT) private readonly client: Sql) {}

  async onApplicationShutdown(): Promise<void> {
    await this.client.end({ timeout: 5 });
    this.logger.log('Conexiones a PostgreSQL cerradas');
  }
}
