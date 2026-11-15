import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  filtrosProductosPublicosSchema,
  lookupProductosSchema,
  type CategoriaPublica,
  type FiltrosProductosPublicosInput,
  type LookupProductosInput,
  type PaginaProductos,
  type ProductoPublico,
  type ProductoPublicoResumen,
} from '@mercado/shared';
import { CachePublica } from '../../../common/http/cache-publica.js';
import { ESQUEMA_ERROR } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Publico } from '../../auth/presentation/decorators/publico.decorator.js';
import { LimitePorIp } from '../../auth/presentation/guards/limite-ip.guard.js';
import {
  ConsultarProductosCarritoUseCase,
  ListarCategoriasPublicasUseCase,
  ListarProductosPublicosUseCase,
  VerProductoPublicoUseCase,
} from '../application/marketplace/marketplace.use-cases.js';

/**
 * Productos y categorías del marketplace: públicos, sin sesión, con límite por IP (FR-002 a FR-005).
 * Los listados llevan caché pública de 60 s; los detalles y `lookup`, no.
 */
@ApiTags('marketplace')
@Controller('marketplace')
@Publico()
@LimitePorIp('marketplace')
@ApiResponse({ status: 429, description: '`DEMASIADAS_PETICIONES`', schema: ESQUEMA_ERROR })
export class MarketplaceController {
  constructor(
    private readonly listarCategorias: ListarCategoriasPublicasUseCase,
    private readonly listarProductos: ListarProductosPublicosUseCase,
    private readonly verProducto: VerProductoPublicoUseCase,
    private readonly consultarCarrito: ConsultarProductosCarritoUseCase,
  ) {}

  @Get('categories')
  @CachePublica()
  @ApiOperation({
    operationId: 'listarCategoriasPublicas',
    summary: 'Categorías con al menos un producto visible (caché 60 s)',
  })
  categorias(): Promise<CategoriaPublica[]> {
    return this.listarCategorias.ejecutar();
  }

  @Get('stores/:stallId/products')
  @CachePublica()
  @ApiOperation({
    operationId: 'listarProductosDeTienda',
    summary: 'Productos ACTIVOS de la tienda; categoría, búsqueda sin tildes y cursor (caché 60 s)',
  })
  @ApiParam({ name: 'stallId', format: 'uuid' })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  deTienda(
    @Param('stallId') stallId: string,
    @Query(new ZodValidationPipe(filtrosProductosPublicosSchema))
    filtros: FiltrosProductosPublicosInput,
  ): Promise<PaginaProductos> {
    return this.listarProductos.ejecutar(filtros, stallId);
  }

  @Get('products')
  @CachePublica()
  @ApiOperation({
    operationId: 'buscarProductos',
    summary: 'Búsqueda global con filtro por categoría y paginación por cursor (caché 60 s)',
  })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  buscar(
    @Query(new ZodValidationPipe(filtrosProductosPublicosSchema))
    filtros: FiltrosProductosPublicosInput,
  ): Promise<PaginaProductos> {
    return this.listarProductos.ejecutar(filtros);
  }

  // `lookup` va antes que `:productId` para que no se tome como un id.
  @Get('products/lookup')
  @ApiOperation({
    operationId: 'consultarProductosDelCarrito',
    summary: 'Precio y disponibilidad vigentes de hasta 50 productos; solo devuelve los visibles',
  })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  lookup(
    @Query(new ZodValidationPipe(lookupProductosSchema)) consulta: LookupProductosInput,
  ): Promise<ProductoPublicoResumen[]> {
    return this.consultarCarrito.ejecutar(consulta.ids);
  }

  @Get('products/:productId')
  @ApiOperation({
    operationId: 'verProductoPublico',
    summary: 'Detalle; inactivo, de puesto no ACTIVO o inexistente → 404 idéntico (FR-005)',
  })
  @ApiParam({ name: 'productId', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  ver(@Param('productId') productId: string): Promise<ProductoPublico> {
    return this.verProducto.ejecutar(productId);
  }
}
