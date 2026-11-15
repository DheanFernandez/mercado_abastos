import { Inject, Injectable } from '@nestjs/common';
import type {
  CategoriaPublica,
  FiltrosProductosPublicosInput,
  PaginaProductos,
  ProductoPublico,
  ProductoPublicoResumen,
} from '@mercado/shared';
import { AppException } from '../../../../common/http/app-exception.js';
import { ErrorDominio } from '../../../../common/domain/error-dominio.js';
import { codificarCursor, decodificarCursor } from '../../domain/cursor.js';
import { prepararBusqueda } from '../../domain/busqueda.js';
import {
  MARKETPLACE_REPOSITORY,
  type FilaProductoPublico,
  type MarketplaceRepository,
} from '../ports/marketplace.repository.js';
import { VistasPublicas } from './vistas-publicas.js';

/** Mismo mensaje para un producto inactivo, de un puesto no público o inexistente (FR-005). */
export const productoPublicoNoEncontrado = () =>
  new ErrorDominio('NO_ENCONTRADO', 'El producto no existe o no está disponible.');

@Injectable()
export class ListarCategoriasPublicasUseCase {
  constructor(@Inject(MARKETPLACE_REPOSITORY) private readonly repo: MarketplaceRepository) {}

  async ejecutar(): Promise<CategoriaPublica[]> {
    return (await this.repo.categoriasConProductos()).map((c) => ({ id: c.id, name: c.nombre }));
  }
}

/** Productos de una tienda (con `puestoId`) o de todo el mercado: búsqueda, categoría y cursor. */
@Injectable()
export class ListarProductosPublicosUseCase {
  constructor(
    @Inject(MARKETPLACE_REPOSITORY) private readonly repo: MarketplaceRepository,
    private readonly vistas: VistasPublicas,
  ) {}

  async ejecutar(
    filtros: FiltrosProductosPublicosInput,
    puestoId?: string,
  ): Promise<PaginaProductos> {
    let despues = null;
    if (filtros.after !== undefined) {
      despues = decodificarCursor(filtros.after);
      if (!despues) {
        throw new AppException('VALIDACION', 'Revisa los datos ingresados.', {
          details: { campos: [{ campo: 'after', mensaje: 'El cursor no es válido.' }] },
        });
      }
    }
    if (puestoId !== undefined && !(await this.repo.tiendaVisible(puestoId))) {
      throw new ErrorDominio('NO_ENCONTRADO', 'La tienda no existe o no está disponible.');
    }
    const filas = await this.repo.listarProductos({
      puestoId,
      categoriaId: filtros.categoryId,
      texto: prepararBusqueda(filtros.q),
      despues,
      limite: filtros.limit + 1,
    });
    const pagina = filas.slice(0, filtros.limit);
    const ultimo: FilaProductoPublico | undefined = pagina.at(-1);
    return {
      items: pagina.map((f) => this.vistas.resumen(f)),
      nextCursor:
        filas.length > filtros.limit && ultimo
          ? codificarCursor({ nombre: ultimo.nombreBusqueda, id: ultimo.id })
          : null,
    };
  }
}

@Injectable()
export class VerProductoPublicoUseCase {
  constructor(
    @Inject(MARKETPLACE_REPOSITORY) private readonly repo: MarketplaceRepository,
    private readonly vistas: VistasPublicas,
  ) {}

  async ejecutar(productoId: string): Promise<ProductoPublico> {
    const detalle = await this.repo.buscarProducto(productoId);
    if (!detalle) throw productoPublicoNoEncontrado();
    return this.vistas.detalle(detalle);
  }
}

/** Precio y disponibilidad vigentes de los productos del carrito; los no visibles simplemente no aparecen. */
@Injectable()
export class ConsultarProductosCarritoUseCase {
  constructor(
    @Inject(MARKETPLACE_REPOSITORY) private readonly repo: MarketplaceRepository,
    private readonly vistas: VistasPublicas,
  ) {}

  async ejecutar(ids: string[]): Promise<ProductoPublicoResumen[]> {
    return (await this.repo.consultarPorIds(ids)).map((f) => this.vistas.resumen(f));
  }
}
