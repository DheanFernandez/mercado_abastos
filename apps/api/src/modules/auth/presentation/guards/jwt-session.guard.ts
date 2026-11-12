import {
  Inject,
  Injectable,
  Logger,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppException } from '../../../../common/http/app-exception.js';
import { RELOJ, type Reloj } from '../../application/ports/reloj.js';
import { SESSION_CACHE, type SessionCache } from '../../application/ports/session-cache.js';
import {
  SESIONES_REPOSITORY,
  type SesionesRepository,
} from '../../application/ports/sesiones.repository.js';
import { TOKEN_SERVICE, type TokenService } from '../../application/ports/token.service.js';
import { debeRegistrarActividad, esSesionValida } from '../../domain/sesion.js';
import { ES_PUBLICO } from '../decorators/publico.decorator.js';

const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/;

/**
 * Guard global de sesión (FR-030, research R2). Para toda ruta no marcada con `@Publico()`:
 *
 * 1. Exige `Authorization: Bearer <jwt>` con firma, `aud`, `iss` y `exp` válidos → si no, 401.
 * 2. Si Redis tiene la marca `sess:{sid}`, la sesión se comprobó hace menos de 60 s: pasa.
 * 3. Si no (o si Redis falla), comprueba la sesión en PostgreSQL → si no es válida, 401; si lo es,
 *    registra la actividad (como mucho una vez por minuto) y reescribe la marca sin esperarla.
 */
@Injectable()
export class JwtSessionGuard implements CanActivate {
  private readonly logger = new Logger(JwtSessionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    @Inject(TOKEN_SERVICE) private readonly tokens: TokenService,
    @Inject(SESSION_CACHE) private readonly cache: SessionCache,
    @Inject(SESIONES_REPOSITORY) private readonly sesiones: SesionesRepository,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const publico = this.reflector.getAllAndOverride<boolean>(ES_PUBLICO, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (publico) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const token = BEARER.exec(req.headers.authorization ?? '')?.[1];
    const claims = token ? await this.tokens.verificar(token) : null;
    if (!claims) {
      throw new AppException('NO_AUTENTICADO', 'Inicia sesión para continuar.');
    }

    if ((await this.cache.consultar(claims.sesionId)) === 'VALIDA') {
      req.usuario = { id: claims.usuarioId, rol: claims.rol, sesionId: claims.sesionId };
      return true;
    }

    const ahora = this.reloj.ahora();
    const encontrada = await this.sesiones.buscarConUsuario(claims.sesionId);
    if (
      !encontrada ||
      encontrada.usuario.id !== claims.usuarioId ||
      !esSesionValida(encontrada.sesion, encontrada.usuario.estado, ahora)
    ) {
      throw new AppException(
        'SESION_INVALIDA',
        'Tu sesión ya no es válida. Inicia sesión de nuevo.',
      );
    }
    if (debeRegistrarActividad(encontrada.sesion, ahora)) {
      await this.sesiones.tocarActividad(claims.sesionId, ahora);
    }
    // Sin await: con Redis lento o caído la petición no espera (principio V).
    this.cache.marcar(claims.sesionId).catch((error: unknown) => this.logger.warn(String(error)));

    req.usuario = {
      id: encontrada.usuario.id,
      rol: encontrada.usuario.rol,
      sesionId: claims.sesionId,
    };
    return true;
  }
}
