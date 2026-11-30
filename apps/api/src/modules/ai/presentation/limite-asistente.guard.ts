import { CanActivate, ExecutionContext, Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Request } from 'express';
import { AppException } from '../../../common/http/app-exception.js';
import { REDIS_ACELERACION } from '../../../redis/redis.module.js';

const MAX_POR_VENTANA = 10;
const VENTANA_SEGUNDOS = 60;

const SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return { n, ttl }
`;

/** 10 peticiones por minuto por usuario autenticado. Sin Redis el límite se desactiva (como el resto). */
@Injectable()
export class LimiteAsistenteGuard implements CanActivate {
  private readonly logger = new Logger(LimiteAsistenteGuard.name);

  constructor(@Inject(REDIS_ACELERACION) private readonly redis: Redis) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const usuario = context.switchToHttp().getRequest<Request>().usuario;
    if (!usuario) return true;
    try {
      const [n, ttl] = (await this.redis.eval(
        SCRIPT,
        1,
        `rl:ia:${usuario.id}`,
        VENTANA_SEGUNDOS * 1000,
      )) as [number, number];
      if (n > MAX_POR_VENTANA) {
        throw new AppException(
          'DEMASIADAS_PETICIONES',
          'Demasiadas consultas al asistente. Espera un momento.',
          { headers: { 'Retry-After': String(Math.max(1, Math.ceil(ttl / 1000))) } },
        );
      }
    } catch (error) {
      if (error instanceof AppException) throw error;
      this.logger.warn('Límite del asistente desactivado (Redis no responde)');
    }
    return true;
  }
}
