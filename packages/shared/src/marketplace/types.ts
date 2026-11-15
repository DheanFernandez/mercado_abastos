import type { ModoVenta } from '../catalog/enums.js';
import type { TiendaResumen } from '../orders/types.js';

// Tipos de respuesta del marketplace público (contracts/openapi.yaml de la spec 005+006).

export interface CategoriaPublica {
  id: string;
  name: string;
}

export interface TiendaPublica {
  stallId: string;
  code: string;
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
  store: TiendaResumen;
}

export interface ProductoPublico extends ProductoPublicoResumen {
  description: string | null;
  /** Hasta 3; la principal primero. */
  images: ImagenPublica[];
  category: CategoriaPublica;
}

export interface PaginaProductos {
  items: ProductoPublicoResumen[];
  nextCursor: string | null;
}
