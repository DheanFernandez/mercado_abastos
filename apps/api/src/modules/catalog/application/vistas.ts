import { Inject, Injectable } from '@nestjs/common';
import {
  ALMACEN_IMAGENES,
  type AlmacenImagenes,
} from '../../../common/storage/almacen-imagenes.port.js';
import type { Ejecutor } from '../../../database/transaction.js';
import type { ImagenProducto, Producto } from '../domain/tipos.js';
import { IMAGENES_REPOSITORY, type ImagenesRepository } from './ports/imagenes.repository.js';

export interface ImagenConUrl extends ImagenProducto {
  url: string;
}

export interface VistaProducto {
  producto: Producto;
  imagenes: ImagenConUrl[];
}

export interface VistaProductoResumen {
  producto: Producto;
  imagenPrincipalUrl: string | null;
}

/** Compone productos con sus imágenes y las URL públicas (SC-007: una consulta de imágenes por lote). */
@Injectable()
export class VistasCatalogo {
  constructor(
    @Inject(IMAGENES_REPOSITORY) private readonly imagenes: ImagenesRepository,
    @Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes,
  ) {}

  private conUrl(imagen: ImagenProducto): ImagenConUrl {
    return { ...imagen, url: this.almacen.urlPublica(imagen.ruta) };
  }

  async producto(producto: Producto, ejecutor?: Ejecutor): Promise<VistaProducto> {
    const imagenes = await this.imagenes.listarDeProductos([producto.id], ejecutor);
    return { producto, imagenes: imagenes.map((i) => this.conUrl(i)) };
  }

  async resumenes(productos: Producto[]): Promise<VistaProductoResumen[]> {
    const imagenes = await this.imagenes.listarDeProductos(productos.map((p) => p.id));
    const principales = new Map(imagenes.filter((i) => i.principal).map((i) => [i.productoId, i]));
    return productos.map((producto) => {
      const principal = principales.get(producto.id);
      return { producto, imagenPrincipalUrl: principal ? this.conUrl(principal).url : null };
    });
  }
}
