import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { redactSecrets } from '../../../common/redact.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { REDIS_ACELERACION } from '../../../redis/redis.module.js';
import type { AccionLimitada, LimiteIp, ResultadoLimite } from '../application/ports/limite-ip.js';

// Ventana fija: INCR y, en la primera petición de la ventana, PEXPIRE. Devuelve { n, ttl_ms }.
const SCRIPT_LIMITE = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { n, ttl }
`;

type ClaveLimite =
  | 'AUTH_RL_REGISTRO'
  | 'AUTH_RL_LOGIN'
  | 'AUTH_RL_REFRESH'
  | 'AUTH_RL_LOGOUT'
  | 'AUTH_RL_RECUPERACION'
  | 'AUTH_RL_TOKEN'
  | 'MARKETPLACE_RL_PUBLICO'
  | 'ORDERS_RL_CREAR'
  | 'ORDERS_RL_CREAR_IP'
  | 'ORDERS_RL_COTIZAR'
  | 'PAGOS_RL_WEBHOOK'
  | 'PAGOS_RL_USUARIO';

const VARIABLE: Record<AccionLimitada, ClaveLimite> = {
  registro: 'AUTH_RL_REGISTRO',
  login: 'AUTH_RL_LOGIN',
  refresh: 'AUTH_RL_REFRESH',
  logout: 'AUTH_RL_LOGOUT',
  recuperacion: 'AUTH_RL_RECUPERACION',
  token: 'AUTH_RL_TOKEN',
  marketplace: 'MARKETPLACE_RL_PUBLICO',
  pedido: 'ORDERS_RL_CREAR',
  pedido_ip: 'ORDERS_RL_CREAR_IP',
  cotizar: 'ORDERS_RL_COTIZAR',
  pagos_webhook: 'PAGOS_RL_WEBHOOK',
  pagos_preferencia: 'PAGOS_RL_USUARIO',
  pagos_verificar: 'PAGOS_RL_USUARIO',
};

const PERMITIDO: ResultadoLimite = { permitido: true, reintentarEnSegundos: 0 };

/** Cliente con el comando `limiteIp` registrado por defineCommand (RL_EVALSHA). */
type RedisConLimite = Redis & { limiteIp(clave: string, ventanaMs: number): Promise<unknown> };

/**
 * Límites por IP en Redis (FR-011, research R5): claves `rl:{accion}:{ip}`. Si Redis falla, el
 * límite se desactiva (degradación aceptada en el plan): el bloqueo por email sigue protegiendo.
 */
@Injectable()
export class RedisLimiteIp implements LimiteIp {
  private readonly logger = new Logger(RedisLimiteIp.name);

  /** RL_EVALSHA=true (solo carga local): el script se registra una vez y viaja como EVALSHA (40 bytes). */
  private readonly evalsha: boolean;

  constructor(
    @Inject(REDIS_ACELERACION) private readonly redis: Redis,
    @Inject(APP_CONFIG)
    private readonly config: Pick<AppConfig, ClaveLimite> & Partial<Pick<AppConfig, 'RL_EVALSHA'>>,
  ) {
    this.evalsha = config.RL_EVALSHA === true;
    // defineCommand usa EVALSHA y, si Redis no tiene el script (NOSCRIPT), lo reenvía con EVAL.
    if (
      this.evalsha &&
      typeof (redis as unknown as { limiteIp?: unknown }).limiteIp !== 'function'
    ) {
      redis.defineCommand('limiteIp', { numberOfKeys: 1, lua: SCRIPT_LIMITE });
    }
  }

  async consumir(accion: AccionLimitada, clave: string): Promise<ResultadoLimite> {
    const { max, ventanaSegundos } = this.config[VARIABLE[accion]];
    try {
      const [n, ttl] = (
        this.evalsha
          ? await (this.redis as RedisConLimite).limiteIp(
              `rl:${accion}:${clave}`,
              ventanaSegundos * 1000,
            )
          : await this.redis.eval(SCRIPT_LIMITE, 1, `rl:${accion}:${clave}`, ventanaSegundos * 1000)
      ) as [number, number];
      return n <= max
        ? PERMITIDO
        : { permitido: false, reintentarEnSegundos: Math.max(1, Math.ceil(ttl / 1000)) };
    } catch (error) {
      const mensaje = error instanceof Error ? error.message || error.name : String(error);
      this.logger.warn(`Límite por IP desactivado (Redis no responde): ${redactSecrets(mensaje)}`);
      return PERMITIDO;
    }
  }
}
