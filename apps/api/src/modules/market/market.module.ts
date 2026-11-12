import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditoriaMercado } from './application/auditar.js';
import { HISTORIAL_ESTADO_PUESTO_REPOSITORY } from './application/ports/historial-estado-puesto.repository.js';
import { PUESTOS_REPOSITORY } from './application/ports/puestos.repository.js';
import { SECTORES_REPOSITORY } from './application/ports/sectores.repository.js';
import { TIENDAS_REPOSITORY } from './application/ports/tiendas.repository.js';
import {
  CambiarEstadoPuestoUseCase,
  CrearPuestoUseCase,
  DetallePuestos,
  EditarPuestoUseCase,
  TransicionPuesto,
  VerPlanoUseCase,
  VerPuestoUseCase,
} from './application/puestos/puestos.use-cases.js';
import {
  CrearSectorUseCase,
  EditarSectorUseCase,
  EliminarSectorUseCase,
  ListarSectoresUseCase,
} from './application/sectores/sectores.use-cases.js';
import { VistasPuestos } from './application/vistas.js';
import { DrizzleHistorialEstadoPuestoRepository } from './infrastructure/drizzle-historial-estado-puesto.repository.js';
import { DrizzlePuestosRepository } from './infrastructure/drizzle-puestos.repository.js';
import { DrizzleSectoresRepository } from './infrastructure/drizzle-sectores.repository.js';
import { DrizzleTiendasRepository } from './infrastructure/drizzle-tiendas.repository.js';
import { SectorsController } from './presentation/sectors.controller.js';
import { StallsController } from './presentation/stalls.controller.js';

/**
 * Mercado, puestos, comerciantes y tiendas virtuales (spec 002). Depende de auth (directorio de
 * usuarios y restricciones de rol, research R2) y de audit; ninguno de los dos depende de market.
 */
@Module({
  imports: [AuthModule, AuditModule],
  controllers: [SectorsController, StallsController],
  providers: [
    { provide: SECTORES_REPOSITORY, useClass: DrizzleSectoresRepository },
    { provide: PUESTOS_REPOSITORY, useClass: DrizzlePuestosRepository },
    { provide: TIENDAS_REPOSITORY, useClass: DrizzleTiendasRepository },
    {
      provide: HISTORIAL_ESTADO_PUESTO_REPOSITORY,
      useClass: DrizzleHistorialEstadoPuestoRepository,
    },
    AuditoriaMercado,
    VistasPuestos,
    DetallePuestos,
    TransicionPuesto,
    // Historia 1: sectores, puestos, estado y plano.
    ListarSectoresUseCase,
    CrearSectorUseCase,
    EditarSectorUseCase,
    EliminarSectorUseCase,
    CrearPuestoUseCase,
    VerPuestoUseCase,
    EditarPuestoUseCase,
    CambiarEstadoPuestoUseCase,
    VerPlanoUseCase,
  ],
})
export class MarketModule {}
