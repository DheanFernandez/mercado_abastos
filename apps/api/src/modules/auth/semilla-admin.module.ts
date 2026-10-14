import { Module, type DynamicModule } from '@nestjs/common';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.schema.js';
import { DatabaseModule } from '../../database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { PASSWORD_HASHER } from './application/ports/password-hasher.js';
import { RELOJ } from './application/ports/reloj.js';
import { USUARIOS_REPOSITORY } from './application/ports/usuarios.repository.js';
import { SembrarAdminUseCase } from './application/sembrar-admin.use-case.js';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher.js';
import { DrizzleUsuariosRepository } from './infrastructure/drizzle-usuarios.repository.js';
import { RelojSistema } from './infrastructure/reloj-sistema.js';

/** Lo único de la configuración que usan los proveedores de la semilla. */
export type ConfigSemillaAdmin = Pick<
  AppConfig,
  'DATABASE_URL' | 'ARGON2_MEMORY_KIB' | 'ARGON2_TIME_COST' | 'ARGON2_PARALLELISM'
>;

/** Configuración de la semilla bajo APP_CONFIG: DatabaseModule solo lee DATABASE_URL. */
@Module({})
class ConfigSemillaModule {
  static con(config: ConfigSemillaAdmin): DynamicModule {
    return {
      module: ConfigSemillaModule,
      global: true,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}

/**
 * Lo mínimo para crear el admin inicial (FR-023): PostgreSQL, auditoría y el caso de uso. Sin HTTP,
 * sin Redis y sin cola de correo, para poder ejecutarlo contra Supabase desde cualquier equipo.
 */
@Module({})
export class SemillaAdminModule {
  static con(config: ConfigSemillaAdmin): DynamicModule {
    return {
      module: SemillaAdminModule,
      imports: [ConfigSemillaModule.con(config), DatabaseModule, AuditModule],
      providers: [
        { provide: RELOJ, useClass: RelojSistema },
        { provide: USUARIOS_REPOSITORY, useClass: DrizzleUsuariosRepository },
        { provide: PASSWORD_HASHER, useValue: new Argon2PasswordHasher(config) },
        SembrarAdminUseCase,
      ],
      exports: [SembrarAdminUseCase],
    };
  }
}
