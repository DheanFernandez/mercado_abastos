import { Inject, Injectable, Logger } from '@nestjs/common';
import type { DependencyCheck, ReadinessStatus } from '@mercado/shared';
import { sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { redactSecrets } from '../common/redact.js';
import { DATABASE, type Database } from '../database/database.module.js';
import { REDIS } from '../redis/redis.module.js';

export const READINESS_TIMEOUT_MS = 3000;

// Drizzle envuelve el error del driver ("Failed query: ..."); la causa real está en `cause`.
function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error ? ` (causa: ${errorText(error.cause)})` : '';
  return `${errorText(error)}${cause}`.replace(/\s+/g, ' ');
}

// Los errores de red de Node (p. ej. AggregateError de ECONNREFUSED) pueden venir sin `message`.
function errorText(error: Error): string {
  if (error.message) return error.message;
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string') return code;
  if (error instanceof AggregateError && error.errors[0] instanceof Error) {
    return errorText(error.errors[0]);
  }
  return error.name;
}

@Injectable()
export class ReadinessService {
  private readonly logger = new Logger(ReadinessService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Pick<Database, 'execute'>,
    @Inject(REDIS) private readonly redis: Pick<Redis, 'ping'>,
  ) {}

  async check(): Promise<ReadinessStatus> {
    const [database, redis] = await Promise.all([
      this.probe('database', () => this.db.execute(sql`select 1`)),
      this.probe('redis', () => this.redis.ping()),
    ]);
    const status = database.status === 'ok' && redis.status === 'ok' ? 'ok' : 'error';
    return { status, checks: { database, redis } };
  }

  private async probe(name: string, run: () => Promise<unknown>): Promise<DependencyCheck> {
    const start = performance.now();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`sin respuesta en ${READINESS_TIMEOUT_MS} ms`)),
        READINESS_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([run(), timeout]);
      return { status: 'ok', latencyMs: Math.round(performance.now() - start) };
    } catch (error) {
      // El detalle va solo al log del servidor, sin URLs; la respuesta HTTP nunca lo incluye.
      this.logger.warn(`${name} no disponible: ${redactSecrets(describe(error))}`);
      return { status: 'error', latencyMs: Math.round(performance.now() - start) };
    } finally {
      clearTimeout(timer);
    }
  }
}
