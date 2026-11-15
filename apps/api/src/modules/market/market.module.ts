import { Module, type OnModuleInit } from '@nestjs/common';
import { StorageModule } from '../../common/storage/storage.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RegistroRestriccionesRol } from '../auth/application/registro-restricciones-rol.js';
import {
  AsignarComercianteUseCase,
  HistorialAsociacionesUseCase,
} from './application/asociacion/asociacion.use-cases.js';
import {
  ConfirmarImagenTiendaUseCase,
  PermisoSubidaImagenTiendaUseCase,
  QuitarImagenTiendaUseCase,
} from './application/imagen-tienda/imagen-tienda.use-cases.js';
import { ASOCIACIONES_REPOSITORY } from './application/ports/asociaciones.repository.js';
import {
  RESTRICCION_COMERCIANTE_CON_PUESTOS,
  RestriccionRolComerciante,
} from './application/restriccion-rol-comerciante.js';
import { DrizzleAsociacionesRepository } from './infrastructure/drizzle-asociaciones.repository.js';
import { AccesoPuestos } from './application/acceso-puestos.service.js';
import { AuditoriaMercado } from './application/auditar.js';
import {
  AbrirCerrarMiTiendaUseCase,
  EditarMiTiendaUseCase,
  ListarMisPuestosUseCase,
  VerMiPuestoUseCase,
} from './application/mis-puestos/mis-puestos.use-cases.js';
import { HISTORIAL_ESTADO_PUESTO_REPOSITORY } from './application/ports/historial-estado-puesto.repository.js';
import { PUESTOS_REPOSITORY } from './application/ports/puestos.repository.js';
import { TIENDAS_PUBLICAS_REPOSITORY } from './application/ports/tiendas-publicas.repository.js';
import {
  ListarTiendasPublicasUseCase,
  VerTiendaPublicaUseCase,
  VistasTiendasPublicas,
} from './application/marketplace/tiendas-publicas.use-cases.js';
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
import { DrizzleTiendasPublicasRepository } from './infrastructure/drizzle-tiendas-publicas.repository.js';
import { DrizzleTiendasRepository } from './infrastructure/drizzle-tiendas.repository.js';
import { MarketplaceStoresController } from './presentation/marketplace-stores.controller.js';
import { MeStallsController } from './presentation/me-stalls.controller.js';
import { SectorsController } from './presentation/sectors.controller.js';
import { StallsController } from './presentation/stalls.controller.js';

/**
 * Mercado, puestos, comerciantes y tiendas virtuales (spec 002). Depende de auth (directorio de
 * usuarios y restricciones de rol, research R2) y de audit; ninguno de los dos depende de market.
 */
@Module({
  imports: [AuthModule, AuditModule, StorageModule],
  controllers: [
    SectorsController,
    StallsController,
    MeStallsController,
    MarketplaceStoresController,
  ],
  providers: [
    { provide: SECTORES_REPOSITORY, useClass: DrizzleSectoresRepository },
    { provide: PUESTOS_REPOSITORY, useClass: DrizzlePuestosRepository },
    { provide: TIENDAS_REPOSITORY, useClass: DrizzleTiendasRepository },
    { provide: ASOCIACIONES_REPOSITORY, useClass: DrizzleAsociacionesRepository },
    { provide: TIENDAS_PUBLICAS_REPOSITORY, useClass: DrizzleTiendasPublicasRepository },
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
    // Historia 2: asociación e historial; FR-016 en el cambio de rol de auth.
    AsignarComercianteUseCase,
    HistorialAsociacionesUseCase,
    RestriccionRolComerciante,
    // Historia 3: mis puestos y mi tienda; RB-01 a través de AccesoPuestos.
    AccesoPuestos,
    ListarMisPuestosUseCase,
    VerMiPuestoUseCase,
    EditarMiTiendaUseCase,
    AbrirCerrarMiTiendaUseCase,
    // Spec 003: imagen de la tienda (mismo flujo de subida que los productos).
    PermisoSubidaImagenTiendaUseCase,
    ConfirmarImagenTiendaUseCase,
    QuitarImagenTiendaUseCase,
    // Specs 005+006: tiendas públicas del marketplace (solo lectura de la vista v_puestos_publicos).
    VistasTiendasPublicas,
    ListarTiendasPublicasUseCase,
    VerTiendaPublicaUseCase,
  ],
  // Spec 003: catalog obtiene el puesto propio (RB-01) solo a través de AccesoPuestos.
  exports: [AccesoPuestos],
})
export class MarketModule implements OnModuleInit {
  constructor(
    private readonly restricciones: RegistroRestriccionesRol,
    private readonly restriccionComerciante: RestriccionRolComerciante,
  ) {}

  /**
   * FR-016 (research R2): registra en auth la regla "un comerciante con puestos no cambia de rol".
   * auth solo conoce el tipo `RestriccionCambioRol`; nunca importa nada de market.
   */
  onModuleInit(): void {
    this.restricciones.registrar(RESTRICCION_COMERCIANTE_CON_PUESTOS, (datos, tx) =>
      this.restriccionComerciante.comprobar(datos, tx),
    );
  }
}
