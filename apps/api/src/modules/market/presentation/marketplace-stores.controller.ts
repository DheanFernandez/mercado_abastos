import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { TiendaPublica } from '@mercado/shared';
import { CachePublica } from '../../../common/http/cache-publica.js';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { Publico } from '../../auth/presentation/decorators/publico.decorator.js';
import { LimitePorIp } from '../../auth/presentation/guards/limite-ip.guard.js';
import {
  ListarTiendasPublicasUseCase,
  VerTiendaPublicaUseCase,
} from '../application/marketplace/tiendas-publicas.use-cases.js';

/** Tiendas del marketplace: públicas, sin sesión (FR-001, FR-005). */
@ApiTags('marketplace')
@Controller('marketplace/stores')
@Publico()
@LimitePorIp('marketplace')
@ApiResponse({ status: 429, description: '`DEMASIADAS_PETICIONES`', schema: ESQUEMA_ERROR })
export class MarketplaceStoresController {
  constructor(
    private readonly listarTiendas: ListarTiendasPublicasUseCase,
    private readonly verTienda: VerTiendaPublicaUseCase,
  ) {}

  @Get()
  @CachePublica()
  @ApiOperation({
    operationId: 'listarTiendas',
    summary: 'Tiendas de puestos ACTIVOS con comerciante ACTIVO (caché 60 s)',
  })
  listar(): Promise<TiendaPublica[]> {
    return this.listarTiendas.ejecutar();
  }

  @Get(':stallId')
  @ApiOperation({
    operationId: 'verTiendaPublica',
    summary: 'Una tienda pública; ausente, inactiva o con comerciante no ACTIVO → 404 idéntico',
  })
  @ApiParam({ name: 'stallId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  ver(@Param('stallId') stallId: string): Promise<TiendaPublica> {
    return this.verTienda.ejecutar(stallId);
  }
}
