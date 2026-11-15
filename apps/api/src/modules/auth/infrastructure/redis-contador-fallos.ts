import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { redactSecrets } from '../../../common/redact.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import { REDIS_ACELERACION } from '../../../redis/redis.module.js';
import { ContarFallosRecientes } from '../../audit/application/contar-fallos-recientes.js';
import type { ContadorFallos, EstadoBloqueo } from '../application/ports/contador-fallos.js';
import { RELOJ, type Reloj } from '../application/ports/reloj.js';
import {
  bloqueadoPorRecuento,
  consultarBloqueo,
  SIN_FALLOS,
  type PoliticaBloqueo,
} from '../domain/politica-bloqueo.js';

// Misma regla que `registrarFallo` del dominio, de forma atómica. Los instantes salen del Reloj de
// la API (ARGV[1]), no de Redis; el TTL de las claves solo sirve para limpiarlas.
// KEYS[1] = auth:fail:{h} (hash con inicio y fallos), KEYS[2] = auth:lock:{h} (bloqueado hasta, ms).
// Devuelve el instante hasta el que queda bloqueado, o 0.
const SCRIPT_FALLO = `
local ahora = tonumber(ARGV[1])
local ventana = tonumber(ARGV[2])
local maximo = tonumber(ARGV[3])
local bloqueo = tonumber(ARGV[4])
local inicio = tonumber(redis.call('HGET', KEYS[1], 'inicio') or '0')
local fallos = tonumber(redis.call('HGET', KEYS[1], 'fallos') or '0')
if inicio == 0 or ahora - inicio >= ventana then
  inicio = ahora
  fallos = 0
end
fallos = fallos + 1
if fallos >= maximo then
  local hasta = ahora + bloqueo
  redis.call('DEL', KEYS[1])
  redis.call('SET', KEYS[2], tostring(hasta), 'PX', bloqueo)
  return hasta
end
redis.call('HSET', KEYS[1], 'inicio', tostring(inicio), 'fallos', tostring(fallos))
redis.call('PEXPIRE', KEYS[1], ventana)
return 0
`;

const NO_BLOQUEADO: EstadoBloqueo = { bloqueado: false, reintentarEnSegundos: 0 };

/** El email nunca va en claro en Redis. */
const huella = (email: string) => createHash('sha256').update(email).digest('hex');

/**
 * Bloqueo por email (FR-010, research R5) en Redis, con respaldo en la auditoría: si Redis falla,
 * los fallos se cuentan en `audit_log` y la regla se sigue cumpliendo (principio V).
 */
@Injectable()
export class RedisContadorFallos implements ContadorFallos {
  private readonly logger = new Logger(RedisContadorFallos.name);
  private readonly politica: PoliticaBloqueo;

  constructor(
    @Inject(REDIS_ACELERACION) private readonly redis: Redis,
    @Inject(APP_CONFIG) config: Pick<AppConfig, 'AUTH_LOCK_MAX_FAILURES' | 'AUTH_LOCK_SECONDS'>,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly auditoria: ContarFallosRecientes,
  ) {
    this.politica = {
      maxFallos: config.AUTH_LOCK_MAX_FAILURES,
      ventanaSegundos: config.AUTH_LOCK_SECONDS,
      bloqueoSegundos: config.AUTH_LOCK_SECONDS,
    };
  }

  async estado(email: string, usuarioId: string | null): Promise<EstadoBloqueo> {
    const ahora = this.reloj.ahora();
    try {
      const hasta = await this.redis.get(`auth:lock:${huella(email)}`);
      return this.resultado(hasta === null ? 0 : Number(hasta), ahora);
    } catch (error) {
      this.avisar('consultar el bloqueo', error);
      return this.respaldo(email, usuarioId, ahora);
    }
  }

  async registrarFallo(email: string, usuarioId: string | null): Promise<EstadoBloqueo> {
    const ahora = this.reloj.ahora();
    const h = huella(email);
    try {
      const hasta = await this.redis.eval(
        SCRIPT_FALLO,
        2,
        `auth:fail:${h}`,
        `auth:lock:${h}`,
        ahora.getTime(),
        this.politica.ventanaSegundos * 1000,
        this.politica.maxFallos,
        this.politica.bloqueoSegundos * 1000,
      );
      return this.resultado(Number(hasta), ahora);
    } catch (error) {
      // El fallo ya quedó en audit_log (LOGIN_FALLIDO con causa CREDENCIALES): basta con contarlo.
      this.avisar('registrar el fallo', error);
      return this.respaldo(email, usuarioId, ahora);
    }
  }

  async reiniciar(email: string): Promise<void> {
    const h = huella(email);
    try {
      await this.redis.del(`auth:fail:${h}`, `auth:lock:${h}`);
    } catch (error) {
      // Sin Redis, el respaldo ya descuenta lo anterior al último LOGIN_OK/RECUPERACION_USADA/CUENTA_ACTIVADA.
      this.avisar('reiniciar el contador', error);
    }
  }

  private resultado(hastaMs: number, ahora: Date): EstadoBloqueo {
    if (!hastaMs) return NO_BLOQUEADO;
    return consultarBloqueo({ ...SIN_FALLOS, bloqueadoHasta: new Date(hastaMs) }, ahora);
  }

  /**
   * Respaldo con la auditoría: fallos del email en la última ventana, posteriores al último
   * reinicio del usuario. Al no saber cuándo empezó el bloqueo, se pide esperar el bloqueo completo.
   */
  private async respaldo(
    email: string,
    usuarioId: string | null,
    ahora: Date,
  ): Promise<EstadoBloqueo> {
    const desde = new Date(ahora.getTime() - this.politica.ventanaSegundos * 1000);
    const fallos = await this.auditoria.contarFallosRecientes(email, usuarioId, desde);
    return bloqueadoPorRecuento(fallos, this.politica)
      ? { bloqueado: true, reintentarEnSegundos: this.politica.bloqueoSegundos }
      : NO_BLOQUEADO;
  }

  private avisar(operacion: string, error: unknown): void {
    const mensaje = error instanceof Error ? error.message || error.name : String(error);
    this.logger.warn(
      `No se pudo ${operacion} en Redis; uso la auditoría: ${redactSecrets(mensaje)}`,
    );
  }
}
