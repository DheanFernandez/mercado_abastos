import { HttpException, HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { ReadinessStatus } from '@mercado/shared';
import { HealthController } from './health.controller.js';
import { ReadinessService } from './readiness.service.js';

const ok: ReadinessStatus = {
  status: 'ok',
  checks: { database: { status: 'ok', latencyMs: 4 }, redis: { status: 'ok', latencyMs: 2 } },
};
const failing: ReadinessStatus = {
  status: 'error',
  checks: { database: { status: 'error', latencyMs: 3000 }, redis: { status: 'ok', latencyMs: 2 } },
};

describe('HealthController', () => {
  let controller: HealthController;
  const readiness = { check: vi.fn<() => Promise<ReadinessStatus>>() };

  beforeEach(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: ReadinessService, useValue: readiness }],
    }).compile();

    controller = moduleRef.get<HealthController>(HealthController);
  });

  it('GET /health responde { status: "ok" } sin consultar dependencias', () => {
    expect(controller.check()).toEqual({ status: 'ok' });
    expect(readiness.check).not.toHaveBeenCalled();
  });

  it('GET /health/ready devuelve el resultado cuando todo está ok', async () => {
    readiness.check.mockResolvedValueOnce(ok);

    await expect(controller.ready()).resolves.toEqual(ok);
  });

  it('GET /health/ready responde 503 con el detalle de checks si algo falla', async () => {
    readiness.check.mockResolvedValueOnce(failing);

    const error = await controller.ready().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect((error as HttpException).getResponse()).toEqual(failing);
  });
});
