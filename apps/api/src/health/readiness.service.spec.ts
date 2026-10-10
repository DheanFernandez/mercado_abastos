import { READINESS_TIMEOUT_MS, ReadinessService } from './readiness.service.js';

const SECRET_URL =
  'postgresql://postgres.ref:super-secreta@aws-0.pooler.supabase.com:5432/postgres';

function createService(
  overrides: { execute?: () => Promise<unknown>; ping?: () => Promise<string> } = {},
) {
  const db = { execute: vi.fn(overrides.execute ?? (() => Promise.resolve([{ '?column?': 1 }]))) };
  const redis = { ping: vi.fn(overrides.ping ?? (() => Promise.resolve('PONG'))) };
  return { service: new ReadinessService(db as never, redis as never), db, redis };
}

describe('ReadinessService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('responde ok cuando PostgreSQL y Redis funcionan', async () => {
    const { service, db, redis } = createService();

    const result = await service.check();

    expect(result.status).toBe('ok');
    expect(result.checks.database).toEqual({ status: 'ok', latencyMs: expect.any(Number) });
    expect(result.checks.redis).toEqual({ status: 'ok', latencyMs: expect.any(Number) });
    expect(db.execute).toHaveBeenCalledOnce();
    expect(redis.ping).toHaveBeenCalledOnce();
  });

  it('responde error si PostgreSQL falla, sin filtrar el mensaje ni credenciales', async () => {
    const { service } = createService({
      execute: () => Promise.reject(new Error(`password authentication failed (${SECRET_URL})`)),
    });

    const result = await service.check();

    expect(result.status).toBe('error');
    expect(result.checks.database.status).toBe('error');
    expect(result.checks.redis.status).toBe('ok');
    const body = JSON.stringify(result);
    expect(body).not.toContain('super-secreta');
    expect(body).not.toContain('password');
  });

  it('responde error si Redis falla', async () => {
    const { service } = createService({ ping: () => Promise.reject(new Error('WRONGPASS')) });

    const result = await service.check();

    expect(result.status).toBe('error');
    expect(result.checks.database.status).toBe('ok');
    expect(result.checks.redis.status).toBe('error');
  });

  it(`marca error si una dependencia no responde en ${READINESS_TIMEOUT_MS} ms`, async () => {
    vi.useFakeTimers();
    const { service } = createService({ ping: () => new Promise<string>(() => {}) });

    const pending = service.check();
    await vi.advanceTimersByTimeAsync(READINESS_TIMEOUT_MS);
    const result = await pending;

    expect(result.status).toBe('error');
    expect(result.checks.redis.status).toBe('error');
    expect(result.checks.redis.latencyMs).toBeGreaterThanOrEqual(READINESS_TIMEOUT_MS);
  });
});
