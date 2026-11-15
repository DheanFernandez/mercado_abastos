import { Module } from '@nestjs/common';
import { StorageModule } from '../../common/storage/storage.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { MarketModule } from '../market/market.module.js';
import { AuditoriaCatalogo } from './application/auditar.js';
import {
  CrearCategoriaUseCase,
  EditarCategoriaUseCase,
  ListarCategoriasUseCase,
} from './application/categorias/categorias.use-cases.js';
import {
  ConfirmarImagenProductoUseCase,
  MarcarImagenPrincipalUseCase,
  PermisoSubidaImagenProductoUseCase,
  QuitarImagenProductoUseCase,
} from './application/imagenes/imagenes.use-cases.js';
import {
  ConsultarProductosCarritoUseCase,
  ListarCategoriasPublicasUseCase,
  ListarProductosPublicosUseCase,
  VerProductoPublicoUseCase,
} from './application/marketplace/marketplace.use-cases.js';
import { VistasPublicas } from './application/marketplace/vistas-publicas.js';
import { MARKETPLACE_REPOSITORY } from './application/ports/marketplace.repository.js';
import { CATEGORIAS_REPOSITORY } from './application/ports/categorias.repository.js';
import { IMAGENES_REPOSITORY } from './application/ports/imagenes.repository.js';
import { PRODUCTOS_REPOSITORY } from './application/ports/productos.repository.js';
import {
  CambiarEstadoProductoUseCase,
  CrearProductoUseCase,
  EditarProductoUseCase,
  ListarProductosUseCase,
  VerProductoUseCase,
} from './application/productos/productos.use-cases.js';
import { AjustarStockUseCase } from './application/stock/ajustar-stock.use-case.js';
import { VistasCatalogo } from './application/vistas.js';
import { DrizzleCategoriasRepository } from './infrastructure/drizzle-categorias.repository.js';
import { DrizzleImagenesRepository } from './infrastructure/drizzle-imagenes.repository.js';
import { DrizzleMarketplaceRepository } from './infrastructure/drizzle-marketplace.repository.js';
import { DrizzleProductosRepository } from './infrastructure/drizzle-productos.repository.js';
import { CategoriesController } from './presentation/categories.controller.js';
import { MarketplaceController } from './presentation/marketplace.controller.js';
import { MeProductsController } from './presentation/me-products.controller.js';

/**
 * Categorías, productos, imágenes y stock del producto (spec 003). Depende de market (solo
 * `AccesoPuestos`, RB-01), de auth (guards de rol) y de audit; ninguno de ellos depende de catalog.
 */
@Module({
  imports: [AuthModule, AuditModule, MarketModule, StorageModule],
  controllers: [CategoriesController, MeProductsController, MarketplaceController],
  providers: [
    { provide: CATEGORIAS_REPOSITORY, useClass: DrizzleCategoriasRepository },
    { provide: PRODUCTOS_REPOSITORY, useClass: DrizzleProductosRepository },
    { provide: IMAGENES_REPOSITORY, useClass: DrizzleImagenesRepository },
    { provide: MARKETPLACE_REPOSITORY, useClass: DrizzleMarketplaceRepository },
    AuditoriaCatalogo,
    VistasCatalogo,
    // Historia 1: categorías.
    CrearCategoriaUseCase,
    ListarCategoriasUseCase,
    EditarCategoriaUseCase,
    // Historia 2: productos; RB-01 a través de AccesoPuestos.
    CrearProductoUseCase,
    ListarProductosUseCase,
    VerProductoUseCase,
    EditarProductoUseCase,
    CambiarEstadoProductoUseCase,
    // Historia 4: ajuste de stock.
    AjustarStockUseCase,
    // Historia 3: imágenes del producto.
    PermisoSubidaImagenProductoUseCase,
    ConfirmarImagenProductoUseCase,
    MarcarImagenPrincipalUseCase,
    QuitarImagenProductoUseCase,
    // Specs 005+006: marketplace público (solo lectura; la visibilidad viene de la vista de market).
    VistasPublicas,
    ListarCategoriasPublicasUseCase,
    ListarProductosPublicosUseCase,
    VerProductoPublicoUseCase,
    ConsultarProductosCarritoUseCase,
  ],
})
export class CatalogModule {}
