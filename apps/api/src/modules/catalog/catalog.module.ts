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
import { CATEGORIAS_REPOSITORY } from './application/ports/categorias.repository.js';
import { DrizzleCategoriasRepository } from './infrastructure/drizzle-categorias.repository.js';
import { CategoriesController } from './presentation/categories.controller.js';

/**
 * Categorías, productos, imágenes y stock del producto (spec 003). Depende de market (solo
 * `AccesoPuestos`, RB-01), de auth (guards de rol) y de audit; ninguno de ellos depende de catalog.
 */
@Module({
  imports: [AuthModule, AuditModule, MarketModule, StorageModule],
  controllers: [CategoriesController],
  providers: [
    { provide: CATEGORIAS_REPOSITORY, useClass: DrizzleCategoriasRepository },
    AuditoriaCatalogo,
    // Historia 1: categorías.
    CrearCategoriaUseCase,
    ListarCategoriasUseCase,
    EditarCategoriaUseCase,
  ],
})
export class CatalogModule {}
