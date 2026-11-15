import type {
  AjusteStockInput,
  CategoriaInput,
  Categoria,
  ConfirmarImagenInput,
  EdicionCategoriaInput,
  EdicionProductoInput,
  EstadoProducto,
  ImagenProducto,
  PermisoSubida,
  PermisoSubidaInput,
  Producto,
  ProductoInput,
  ProductoResumen,
  Tienda,
} from '@mercado/shared';
import { api } from '@/lib/auth/api-client';

// Operaciones de specs/003-productos-inventario/contracts/openapi.yaml (16). La API vuelve a validar y a
// comprobar permisos en cada una; aquí solo se tipan.

const id = (valor: string) => encodeURIComponent(valor);
const producto = (puestoId: string, productId: string) =>
  `/me/stalls/${id(puestoId)}/products/${id(productId)}`;

// Categorías
export const listarCategorias = () => api<Categoria[]>('/categories');
export const crearCategoria = (datos: CategoriaInput) =>
  api<Categoria>('/categories', { metodo: 'POST', cuerpo: datos });
export const editarCategoria = (categoriaId: string, datos: EdicionCategoriaInput) =>
  api<Categoria>(`/categories/${id(categoriaId)}`, { metodo: 'PATCH', cuerpo: datos });

// Productos
export interface FiltrosProductos {
  status?: EstadoProducto;
  categoryId?: string;
  q?: string;
}
export function listarProductos(puestoId: string, filtros: FiltrosProductos = {}) {
  const consulta = new URLSearchParams();
  if (filtros.status) consulta.set('status', filtros.status);
  if (filtros.categoryId) consulta.set('categoryId', filtros.categoryId);
  if (filtros.q?.trim()) consulta.set('q', filtros.q.trim());
  const texto = consulta.toString();
  return api<ProductoResumen[]>(`/me/stalls/${id(puestoId)}/products${texto ? `?${texto}` : ''}`);
}
export const crearProducto = (puestoId: string, datos: ProductoInput) =>
  api<Producto>(`/me/stalls/${id(puestoId)}/products`, { metodo: 'POST', cuerpo: datos });
export const verProducto = (puestoId: string, productId: string) =>
  api<Producto>(producto(puestoId, productId));
export const editarProducto = (puestoId: string, productId: string, datos: EdicionProductoInput) =>
  api<Producto>(producto(puestoId, productId), { metodo: 'PATCH', cuerpo: datos });
export const cambiarEstadoProducto = (
  puestoId: string,
  productId: string,
  status: EstadoProducto,
) =>
  api<Producto>(`${producto(puestoId, productId)}/status`, {
    metodo: 'PUT',
    cuerpo: { status },
  });
export const ajustarStock = (puestoId: string, productId: string, datos: AjusteStockInput) =>
  api<Producto>(`${producto(puestoId, productId)}/stock`, { metodo: 'PUT', cuerpo: datos });

// Imágenes de producto
export const permisoSubidaImagenProducto = (
  puestoId: string,
  productId: string,
  datos: PermisoSubidaInput,
) =>
  api<PermisoSubida>(`${producto(puestoId, productId)}/images/upload-url`, {
    metodo: 'POST',
    cuerpo: datos,
  });
export const confirmarImagenProducto = (
  puestoId: string,
  productId: string,
  datos: ConfirmarImagenInput,
) =>
  api<ImagenProducto>(`${producto(puestoId, productId)}/images`, {
    metodo: 'POST',
    cuerpo: datos,
  });
export const marcarImagenPrincipal = (puestoId: string, productId: string, imageId: string) =>
  api<Producto>(`${producto(puestoId, productId)}/images/${id(imageId)}/primary`, {
    metodo: 'PUT',
  });
export const quitarImagenProducto = (puestoId: string, productId: string, imageId: string) =>
  api<Producto>(`${producto(puestoId, productId)}/images/${id(imageId)}`, { metodo: 'DELETE' });

// Imagen de la tienda
export const permisoSubidaImagenTienda = (puestoId: string, datos: PermisoSubidaInput) =>
  api<PermisoSubida>(`/me/stalls/${id(puestoId)}/store/image/upload-url`, {
    metodo: 'POST',
    cuerpo: datos,
  });
export const confirmarImagenTienda = (puestoId: string, datos: ConfirmarImagenInput) =>
  api<Tienda>(`/me/stalls/${id(puestoId)}/store/image`, { metodo: 'PUT', cuerpo: datos });
export const quitarImagenTienda = (puestoId: string) =>
  api<Tienda>(`/me/stalls/${id(puestoId)}/store/image`, { metodo: 'DELETE' });
