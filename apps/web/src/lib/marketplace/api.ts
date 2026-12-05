import type {
  CategoriaPublica,
  OrdenProductos,
  PaginaProductos,
  ProductoPublico,
  ProductoPublicoResumen,
  TiendaPublica,
} from '@mercado/shared';
import { api } from '@/lib/auth/api-client';

// Operaciones públicas de specs/005-marketplace-pedidos/contracts/openapi.yaml (sin sesión). La API vuelve a
// validar todo; aquí solo se tipan.

const id = (valor: string) => encodeURIComponent(valor);

export interface FiltrosProductosPublicos {
  q?: string;
  categoryId?: string;
  /** Slug de la categoría (spec 011). */
  categoria?: string;
  orden?: OrdenProductos;
  after?: string;
}

function consulta(filtros: FiltrosProductosPublicos): string {
  const params = new URLSearchParams();
  if (filtros.q) params.set('q', filtros.q);
  if (filtros.categoryId) params.set('categoryId', filtros.categoryId);
  if (filtros.categoria) params.set('categoria', filtros.categoria);
  if (filtros.orden) params.set('orden', filtros.orden);
  if (filtros.after) params.set('after', filtros.after);
  const texto = params.toString();
  return texto ? `?${texto}` : '';
}

const publica = { autenticada: false } as const;

export const listarCategoriasPublicas = () =>
  api<CategoriaPublica[]>('/marketplace/categories', publica);
export const listarTiendas = () => api<TiendaPublica[]>('/marketplace/stores', publica);
export const verTiendaPublica = (stallId: string) =>
  api<TiendaPublica>(`/marketplace/stores/${id(stallId)}`, publica);
export const listarProductosDeTienda = (stallId: string, filtros: FiltrosProductosPublicos = {}) =>
  api<PaginaProductos>(`/marketplace/stores/${id(stallId)}/products${consulta(filtros)}`, publica);
export const buscarProductos = (filtros: FiltrosProductosPublicos = {}) =>
  api<PaginaProductos>(`/marketplace/products${consulta(filtros)}`, publica);
export const verProductoPublico = (productId: string) =>
  api<ProductoPublico>(`/marketplace/products/${id(productId)}`, publica);
/** Precio y disponibilidad vigentes de hasta 50 productos; los que ya no están visibles no aparecen. */
export const consultarProductosDelCarrito = (ids: string[]) =>
  api<ProductoPublicoResumen[]>(
    `/marketplace/products/lookup?ids=${ids.map(id).join(',')}`,
    publica,
  );
