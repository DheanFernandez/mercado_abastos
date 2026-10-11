import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditModule } from '../audit/audit.module.js';
import { RELOJ } from './application/ports/reloj.js';
import { SESSION_CACHE } from './application/ports/session-cache.js';
import { SESIONES_REPOSITORY } from './application/ports/sesiones.repository.js';
import { TOKEN_SERVICE } from './application/ports/token.service.js';
import { USUARIOS_REPOSITORY } from './application/ports/usuarios.repository.js';
import { DrizzleSesionesRepository } from './infrastructure/drizzle-sesiones.repository.js';
import { DrizzleUsuariosRepository } from './infrastructure/drizzle-usuarios.repository.js';
import { JoseTokenService } from './infrastructure/jose-token.service.js';
import { RedisSessionCache } from './infrastructure/redis-session-cache.js';
import { RelojSistema } from './infrastructure/reloj-sistema.js';
import { JwtSessionGuard } from './presentation/guards/jwt-session.guard.js';
import { RolesGuard } from './presentation/guards/roles.guard.js';

/**
 * Usuarios, sesiones y permisos (spec 001). Registra los guards globales en este orden: primero la
 * sesión (401) y después el rol (403). Toda ruta de la API pasa por ellos.
 */
@Module({
  imports: [AuditModule],
  providers: [
    { provide: RELOJ, useClass: RelojSistema },
    { provide: TOKEN_SERVICE, useClass: JoseTokenService },
    { provide: USUARIOS_REPOSITORY, useClass: DrizzleUsuariosRepository },
    { provide: SESIONES_REPOSITORY, useClass: DrizzleSesionesRepository },
    { provide: SESSION_CACHE, useClass: RedisSessionCache },
    { provide: APP_GUARD, useClass: JwtSessionGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [RELOJ, TOKEN_SERVICE, USUARIOS_REPOSITORY, SESIONES_REPOSITORY, SESSION_CACHE],
})
export class AuthModule {}
