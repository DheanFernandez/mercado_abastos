import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { MENSAJE_ACCESO_DENEGADO } from '../../../../common/domain/mensajes.js';
import { Reflector } from '@nestjs/core';
import type { Rol } from '@mercado/shared';
import type { Request } from 'express';
import { AppException } from '../../../../common/http/app-exception.js';
import { ES_PUBLICO } from '../decorators/publico.decorator.js';
import { ROLES_PERMITIDOS } from '../decorators/roles.decorator.js';

/**
 * 403 por rol no permitido. Lleva método, ruta y roles permitidos para auditar el intento
 * (FR-032), pero no los incluye en el cuerpo de la respuesta.
 */
export class AccesoDenegadoException extends AppException {
  constructor(
    readonly metodo: string,
    readonly ruta: string,
    readonly rolesPermitidos: readonly Rol[],
  ) {
    super('ACCESO_DENEGADO', MENSAJE_ACCESO_DENEGADO);
    this.name = 'AccesoDenegadoException';
  }
}

/**
 * Guard global de roles (FR-030), después de `JwtSessionGuard`. Denegación por defecto: una ruta
 * que no es `@Publico()` y no declara `@Roles(...)` responde 403 a cualquier rol.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const objetivos = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(ES_PUBLICO, objetivos)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    if (!req.usuario) {
      throw new AppException('NO_AUTENTICADO', 'Inicia sesión para continuar.');
    }
    const permitidos = this.reflector.getAllAndOverride<Rol[]>(ROLES_PERMITIDOS, objetivos) ?? [];
    if (!permitidos.includes(req.usuario.rol)) {
      const ruta = (req.originalUrl ?? req.url ?? '').split('?')[0] ?? '';
      throw new AccesoDenegadoException(req.method, ruta, permitidos);
    }
    return true;
  }
}
