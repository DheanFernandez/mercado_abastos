import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.schema.js';
import { AuditModule } from '../audit/audit.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ActivarCuentaUseCase } from './application/activar-cuenta.use-case.js';
import { CambiarRolUseCase } from './application/cambiar-rol.use-case.js';
import { DirectorioUsuarios } from './application/directorio-usuarios.service.js';
import { RegistroRestriccionesRol } from './application/registro-restricciones-rol.js';
import { CorregirUsuarioUseCase } from './application/corregir-usuario.use-case.js';
import { CrearUsuarioUseCase } from './application/crear-usuario.use-case.js';
import { EnlacesActivacion } from './application/enlaces-activacion.service.js';
import { TOKENS_UN_USO_REPOSITORY } from './application/ports/tokens-un-uso.repository.js';
import { ReactivarUseCase } from './application/reactivar.use-case.js';
import { ReenviarActivacionUseCase } from './application/reenviar-activacion.use-case.js';
import { SuspenderUseCase } from './application/suspender.use-case.js';
import { DrizzleTokensUnUsoRepository } from './infrastructure/drizzle-tokens-un-uso.repository.js';
import { AbrirSesion } from './application/abrir-sesion.js';
import { IniciarSesionUseCase } from './application/iniciar-sesion.use-case.js';
import { CONTADOR_FALLOS } from './application/ports/contador-fallos.js';
import { LIMITE_IP } from './application/ports/limite-ip.js';
import { PASSWORD_HASHER } from './application/ports/password-hasher.js';
import { RELOJ } from './application/ports/reloj.js';
import { SESSION_CACHE } from './application/ports/session-cache.js';
import { SESIONES_REPOSITORY } from './application/ports/sesiones.repository.js';
import { TOKEN_SERVICE } from './application/ports/token.service.js';
import { USUARIOS_REPOSITORY } from './application/ports/usuarios.repository.js';
import { RegistrarUseCase } from './application/registrar.use-case.js';
import { RestablecerContrasenaUseCase } from './application/restablecer-contrasena.use-case.js';
import { SolicitarRecuperacionUseCase } from './application/solicitar-recuperacion.use-case.js';
import { COLA_RECUPERACION } from './application/ports/cola-recuperacion.js';
import { ProcesarRecuperacionUseCase } from './application/procesar-recuperacion.use-case.js';
import { BullmqColaRecuperacion } from './infrastructure/bullmq-recuperacion.queue.js';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher.js';
import { DrizzleSesionesRepository } from './infrastructure/drizzle-sesiones.repository.js';
import { DrizzleUsuariosRepository } from './infrastructure/drizzle-usuarios.repository.js';
import { JoseTokenService } from './infrastructure/jose-token.service.js';
import { RedisContadorFallos } from './infrastructure/redis-contador-fallos.js';
import { RedisLimiteIp } from './infrastructure/redis-limite-ip.js';
import { RedisSessionCache } from './infrastructure/redis-session-cache.js';
import { RelojSistema } from './infrastructure/reloj-sistema.js';
import { HISTORIAL_ESTADO_REPOSITORY } from './application/ports/historial-estado.repository.js';
import { ListarUsuariosUseCase } from './application/listar-usuarios.use-case.js';
import { VerUsuarioUseCase } from './application/ver-usuario.use-case.js';
import { DrizzleAccountStatusLogRepository } from './infrastructure/drizzle-account-status-log.repository.js';
import { CerrarSesionUseCase } from './application/cerrar-sesion.use-case.js';
import { RefrescarSesionUseCase } from './application/refrescar-sesion.use-case.js';
import { RevocarSesiones } from './application/revocar-sesiones.service.js';
import { MismoOrigenGuard } from './presentation/guards/mismo-origen.guard.js';
import { AuthController } from './presentation/auth.controller.js';
import { AccesoDenegadoFilter } from './presentation/filters/acceso-denegado.filter.js';
import { UsersController } from './presentation/users.controller.js';
import { MeController } from './presentation/me.controller.js';
import { CambiarContrasenaUseCase } from './application/cambiar-contrasena.use-case.js';
import { EditarPerfilUseCase } from './application/editar-perfil.use-case.js';
import { VerPerfilUseCase } from './application/ver-perfil.use-case.js';
import { JwtSessionGuard } from './presentation/guards/jwt-session.guard.js';
import { LimiteIpGuard, LimiteUsuarioGuard } from './presentation/guards/limite-ip.guard.js';
import { RolesGuard } from './presentation/guards/roles.guard.js';

/**
 * Usuarios, sesiones y permisos (spec 001). Registra los guards globales en este orden: primero la
 * sesión (401) y después el rol (403). Toda ruta de la API pasa por ellos.
 */
@Module({
  imports: [AuditModule, NotificationsModule],
  controllers: [AuthController, UsersController, MeController],
  providers: [
    { provide: RELOJ, useClass: RelojSistema },
    { provide: TOKEN_SERVICE, useClass: JoseTokenService },
    { provide: USUARIOS_REPOSITORY, useClass: DrizzleUsuariosRepository },
    { provide: SESIONES_REPOSITORY, useClass: DrizzleSesionesRepository },
    { provide: SESSION_CACHE, useClass: RedisSessionCache },
    {
      provide: PASSWORD_HASHER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new Argon2PasswordHasher(config),
    },
    { provide: CONTADOR_FALLOS, useClass: RedisContadorFallos },
    { provide: LIMITE_IP, useClass: RedisLimiteIp },
    { provide: HISTORIAL_ESTADO_REPOSITORY, useClass: DrizzleAccountStatusLogRepository },
    { provide: TOKENS_UN_USO_REPOSITORY, useClass: DrizzleTokensUnUsoRepository },
    AbrirSesion,
    RegistrarUseCase,
    IniciarSesionUseCase,
    ListarUsuariosUseCase,
    VerUsuarioUseCase,
    RevocarSesiones,
    RefrescarSesionUseCase,
    CerrarSesionUseCase,
    EnlacesActivacion,
    CrearUsuarioUseCase,
    ActivarCuentaUseCase,
    {
      provide: COLA_RECUPERACION,
      inject: [APP_CONFIG, ProcesarRecuperacionUseCase],
      useFactory: (config: AppConfig, procesar: ProcesarRecuperacionUseCase) =>
        new BullmqColaRecuperacion(config.REDIS_URL, procesar),
    },
    ProcesarRecuperacionUseCase,
    SolicitarRecuperacionUseCase,
    RestablecerContrasenaUseCase,
    ReenviarActivacionUseCase,
    CorregirUsuarioUseCase,
    CambiarRolUseCase,
    SuspenderUseCase,
    ReactivarUseCase,
    VerPerfilUseCase,
    EditarPerfilUseCase,
    CambiarContrasenaUseCase,
    LimiteIpGuard,
    LimiteUsuarioGuard,
    MismoOrigenGuard,
    AccesoDenegadoFilter,
    DirectorioUsuarios,
    RegistroRestriccionesRol,
    { provide: APP_GUARD, useClass: JwtSessionGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [
    RELOJ,
    TOKEN_SERVICE,
    USUARIOS_REPOSITORY,
    SESIONES_REPOSITORY,
    SESSION_CACHE,
    PASSWORD_HASHER,
    // Puerta pública para otros módulos (spec 002, research R2).
    DirectorioUsuarios,
    RegistroRestriccionesRol,
    // Límite por IP de los endpoints públicos de otros módulos (specs 005+006, IX).
    LIMITE_IP,
  ],
})
export class AuthModule {}
