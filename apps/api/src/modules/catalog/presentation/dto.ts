import type {
  Categoria as CategoriaDto,
  ImagenProducto as ImagenProductoDto,
  Producto as ProductoDto,
  ProductoResumen as ProductoResumenDto,
} from '@mercado/shared';
import type { ImagenConUrl, VistaProducto, VistaProductoResumen } from '../application/vistas.js';
import { aCantidad } from '../domain/producto.js';
import type { Categoria, Producto } from '../domain/tipos.js';

// Conversión de las entidades y vistas de catalog a los DTOs de contracts/openapi.yaml de la 003.

export const aCategoriaDto = (categoria: Categoria): CategoriaDto => ({
  id: categoria.id,
  name: categoria.nombre,
  slug: categoria.slug,
  imageUrl: categoria.imagenUrl,
  order: categoria.orden,
  isActive: categoria.activa,
});

const resumen = (producto: Producto, primaryImageUrl: string | null): ProductoResumenDto => ({
  id: producto.id,
  stallId: producto.puestoId,
  name: producto.nombre,
  categoryId: producto.categoriaId,
  saleMode: producto.modoVenta,
  presentation: producto.presentacion,
  priceCents: producto.precioCentimos,
  status: producto.estado,
  stock: aCantidad(producto.stockMilesimas),
  primaryImageUrl,
});

export const aProductoResumenDto = (vista: VistaProductoResumen): ProductoResumenDto =>
  resumen(vista.producto, vista.imagenPrincipalUrl);

export const aImagenDto = (imagen: ImagenConUrl): ImagenProductoDto => ({
  id: imagen.id,
  path: imagen.ruta,
  url: imagen.url,
  position: imagen.posicion,
  isPrimary: imagen.principal,
});

export const aProductoDto = (vista: VistaProducto): ProductoDto => {
  const images = vista.imagenes.map(aImagenDto);
  return {
    ...resumen(vista.producto, images.find((i) => i.isPrimary)?.url ?? null),
    description: vista.producto.descripcion,
    images,
    updatedAt: vista.producto.actualizadoEn.toISOString(),
  };
};
