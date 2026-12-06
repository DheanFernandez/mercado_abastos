import { Inject, Injectable } from '@nestjs/common';
import type {
  CategoriaPublica,
  FiltrosProductosPublicosInput,
  OrdenProductos,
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
    return (await this.repo.categoriasConProductos()).map((c) => ({
      id: c.id,
      name: c.nombre,
      slug: c.slug,
      imageUrl: c.imagenUrl,
      order: c.orden,
    }));
  }
}

/** Valor del último producto de la página según el orden (lo que el cursor guarda). */
function valorDeCursor(orden: OrdenProductos, fila: FilaProductoPublico): string {
  switch (orden) {
    case 'precio_asc':
    case 'precio_desc':
      return String(fila.precioCentimos);
    case 'recientes':
      return fila.creadoEnTexto;
    default:
      return fila.nombreBusqueda;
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
    const campoInvalido = (campo: string, mensaje: string) =>
      new AppException('VALIDACION', 'Revisa los datos ingresados.', {
        details: { campos: [{ campo, mensaje }] },
      });
    let despues = null;
    if (filtros.after !== undefined) {
      despues = decodificarCursor(filtros.after, filtros.orden);
      if (!despues) throw campoInvalido('after', 'El cursor no es válido.');
    }
    if (puestoId !== undefined && !(await this.repo.tiendaVisible(puestoId))) {
      throw new ErrorDominio('NO_ENCONTRADO', 'La tienda no existe o no está disponible.');
    }
    // `categoryId` y `categoria` a la vez solo valen si son la misma categoría.
    if (filtros.categoryId !== undefined && filtros.categoria !== undefined) {
      const id = await this.repo.categoriaIdPorSlug(filtros.categoria);
      if (id !== null && id !== filtros.categoryId) {
        throw campoInvalido('categoria', 'La categoría y su identificador no coinciden.');
      }
    }
    const base = {
      puestoId,
      categoriaId: filtros.categoryId,
      categoriaSlug: filtros.categoria,
      texto: prepararBusqueda(filtros.q),
    };
    const [filas, total] = await Promise.all([
      this.repo.listarProductos({
        ...base,
        orden: filtros.orden,
        despues,
        limite: filtros.limit + 1,
      }),
      this.repo.contarProductos(base),
    ]);
    const pagina = filas.slice(0, filtros.limit);
    const ultimo: FilaProductoPublico | undefined = pagina.at(-1);
    return {
      items: pagina.map((f) => this.vistas.resumen(f)),
      nextCursor:
        filas.length > filtros.limit && ultimo
          ? codificarCursor({
              orden: filtros.orden,
              valor: valorDeCursor(filtros.orden, ultimo),
              id: ultimo.id,
            })
          : null,
      total,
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
