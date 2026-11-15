import { Inject, Injectable } from '@nestjs/common';
import type { TiendaPublica } from '@mercado/shared';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import {
  ALMACEN_IMAGENES,
  type AlmacenImagenes,
} from '../../../../common/storage/almacen-imagenes.port.js';
import {
  TIENDAS_PUBLICAS_REPOSITORY,
  type TiendaPublicaFila,
  type TiendasPublicasRepository,
} from '../ports/tiendas-publicas.repository.js';

/** Mismo mensaje para una tienda inexistente, inactiva o con comerciante no ACTIVO (FR-005). */
export const tiendaNoEncontrada = () =>
  new ErrorDominio('NO_ENCONTRADO', 'La tienda no existe o no está disponible.');

@Injectable()
export class VistasTiendasPublicas {
  constructor(@Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes) {}

  tienda(fila: TiendaPublicaFila): TiendaPublica {
    return {
      stallId: fila.puestoId,
      code: fila.codigo,
      name: fila.nombre,
      description: fila.descripcion,
      imageUrl: fila.imagen ? this.almacen.urlPublica(fila.imagen) : null,
      sectorName: fila.sector,
    };
  }
}

/** Listado de tiendas públicas: solo puestos ACTIVOS con comerciante ACTIVO (FR-001). */
@Injectable()
export class ListarTiendasPublicasUseCase {
  constructor(
    @Inject(TIENDAS_PUBLICAS_REPOSITORY) private readonly tiendas: TiendasPublicasRepository,
    private readonly vistas: VistasTiendasPublicas,
  ) {}

  async ejecutar(): Promise<TiendaPublica[]> {
    return (await this.tiendas.listar()).map((fila) => this.vistas.tienda(fila));
  }
}

@Injectable()
export class VerTiendaPublicaUseCase {
  constructor(
    @Inject(TIENDAS_PUBLICAS_REPOSITORY) private readonly tiendas: TiendasPublicasRepository,
    private readonly vistas: VistasTiendasPublicas,
  ) {}

  async ejecutar(puestoId: string): Promise<TiendaPublica> {
    const fila = await this.tiendas.buscar(puestoId);
    if (!fila) throw tiendaNoEncontrada();
    return this.vistas.tienda(fila);
  }
}
