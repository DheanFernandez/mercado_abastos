import { Controller, Get, HttpException, HttpStatus } from '@nestjs/common';
import type { HealthStatus, ReadinessStatus } from '@mercado/shared';
import { Publico } from '../modules/auth/presentation/decorators/publico.decorator.js';
import { ReadinessService } from './readiness.service.js';

// Público: lo consultan el health check de Render y la página de estado, sin sesión.
@Publico()
@Controller('health')
export class HealthController {
  constructor(private readonly readiness: ReadinessService) {}

  /** Liveness: no toca dependencias. */
  @Get()
  check(): HealthStatus {
    return { status: 'ok' };
  }

  /** Readiness: 200 si PostgreSQL y Redis responden; 503 si alguno falla. */
  @Get('ready')
  async ready(): Promise<ReadinessStatus> {
    const result = await this.readiness.check();
    if (result.status !== 'ok') {
      throw new HttpException(result, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return result;
  }
}
