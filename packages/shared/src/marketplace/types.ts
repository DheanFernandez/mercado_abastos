import type { ModoVenta } from '../catalog/enums.js';
import type { TiendaResumen } from '../orders/types.js';

// Tipos de respuesta del marketplace público (contracts/openapi.yaml de la spec 005+006).

export interface CategoriaPublica {
  id: string;
  name: string;
  /** Spec 011: identificador legible (URL del catálogo), imagen y orden. */
  slug: string;
  imageUrl: string | null;
  order: number;
}

export interface TiendaPublica {
  stallId: string;
  code: string;
  /** Nombre comercial del puesto. */
  name: string;
  description: string | null;
  imageUrl: string | null;
  sectorName: string;
}

export interface ImagenPublica {
  url: string;
  isPrimary: boolean;
}

export interface ProductoPublicoResumen {
  id: string;
  name: string;
  presentation: string;
  saleMode: ModoVenta;
  priceCents: number;
  /** "Disponible" / "Agotado"; nunca el stock exacto. */
  available: boolean;
  imageUrl: string | null;
  /** Spec 011: categoría del producto (etiqueta de la tarjeta). */
  category: CategoriaPublica;
  store: TiendaResumen;
}

export interface ProductoPublico extends ProductoPublicoResumen {
  description: string | null;
  /** Hasta 3; la principal primero. */
  images: ImagenPublica[];
}

export interface PaginaProductos {
  items: ProductoPublicoResumen[];
  nextCursor: string | null;
  /** Spec 011: total de productos que cumplen la búsqueda y la categoría (no solo los de esta página). */
  total: number;
}
