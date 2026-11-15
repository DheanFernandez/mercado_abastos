import {
  applyDecorators,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppException } from '../../../../common/http/app-exception.js';
import {
  LIMITE_IP,
  type AccionLimitada,
  type LimiteIp,
} from '../../application/ports/limite-ip.js';

export const ACCION_LIMITADA = 'auth:limite-ip';

/** Aplica el límite por IP de FR-011 a la ruta y responde 429 con `Retry-After` al superarlo. */
@Injectable()
export class LimiteIpGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(LIMITE_IP) private readonly limite: LimiteIp,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Método primero y clase después: permite declarar el límite en todo un controlador (specs 005+006).
    const accion = this.reflector.getAllAndOverride<AccionLimitada | undefined>(ACCION_LIMITADA, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!accion) return true;
    const req = context.switchToHttp().getRequest<Request>();
    const ip = req.contexto?.ip ?? 'desconocida';
    const { permitido, reintentarEnSegundos } = await this.limite.consumir(accion, ip);
    if (!permitido) {
      throw new AppException(
        'DEMASIADAS_PETICIONES',
        'Demasiadas peticiones desde tu conexión. Inténtalo más tarde.',
        { headers: { 'Retry-After': String(reintentarEnSegundos) } },
      );
    }
    return true;
  }
}

/** `@LimitePorIp('login')`: límite por IP con los valores de AUTH_RL_* (research R5). */
export const LimitePorIp = (accion: AccionLimitada) =>
  applyDecorators(SetMetadata(ACCION_LIMITADA, accion), UseGuards(LimiteIpGuard));
