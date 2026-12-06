import { Inject, Injectable } from '@nestjs/common';
import type { ProductoPublico, ProductoPublicoResumen } from '@mercado/shared';
import {
  ALMACEN_IMAGENES,
  type AlmacenImagenes,
} from '../../../../common/storage/almacen-imagenes.port.js';
import { estaDisponible } from '../../domain/disponibilidad.js';
import type {
  DetalleProductoPublico,
  FilaProductoPublico,
} from '../ports/marketplace.repository.js';

/**
 * Arma las respuestas públicas: URL pública de las imágenes y disponibilidad. Nunca incluye el stock ni
 * el estado del producto (FR-004).
 */
@Injectable()
export class VistasPublicas {
  constructor(@Inject(ALMACEN_IMAGENES) private readonly almacen: AlmacenImagenes) {}

  resumen(fila: FilaProductoPublico): ProductoPublicoResumen {
    return {
      id: fila.id,
      name: fila.nombre,
      presentation: fila.presentacion,
      saleMode: fila.modoVenta,
      priceCents: fila.precioCentimos,
      available: estaDisponible(fila.modoVenta, fila.stockMilesimas),
      imageUrl: fila.imagenPrincipal ? this.almacen.urlPublica(fila.imagenPrincipal) : null,
      category: {
        id: fila.categoria.id,
        name: fila.categoria.nombre,
        slug: fila.categoria.slug,
        imageUrl: fila.categoria.imagenUrl,
        order: fila.categoria.orden,
      },
      store: {
        stallId: fila.puestoId,
        code: fila.puestoCodigo,
        name: fila.tiendaNombre,
        sectorName: fila.sectorNombre,
      },
    };
  }

  detalle(d: DetalleProductoPublico): ProductoPublico {
    return {
      ...this.resumen(d),
      description: d.descripcion,
      images: d.imagenes.map((i) => ({
        url: this.almacen.urlPublica(i.ruta),
        isPrimary: i.principal,
      })),
    };
  }
}
