import type { EstadoProducto, ModoVenta } from './enums.js';

// Tipos de respuesta de specs/003-productos-inventario/contracts/openapi.yaml. Fechas en texto ISO 8601.

export interface Categoria {
  id: string;
  name: string;
  /** Identificador legible único (spec 011), p. ej. "frutas". */
  slug: string;
  /** Ruta `/images/categorias/…` o URL https; `null` si no tiene imagen. */
  imageUrl: string | null;
  /** Orden de aparición (menor primero). */
  order: number;
  isActive: boolean;
}

export interface ImagenProducto {
  id: string;
  path: string;
  /** URL pública del objeto en Storage. */
  url: string;
  position: number;
  isPrimary: boolean;
}

export interface ProductoResumen {
  id: string;
  stallId: string;
  name: string;
  categoryId: string;
  saleMode: ModoVenta;
  presentation: string;
  priceCents: number;
  status: EstadoProducto;
  /** Decimal con 3 decimales, p. ej. "8.500". */
  stock: string;
  primaryImageUrl: string | null;
}

export interface Producto extends ProductoResumen {
  description: string | null;
  images: ImagenProducto[];
  updatedAt: string;
}

export interface PermisoSubida {
  /** URL firmada de un solo objeto. No se audita ni se registra. */
  uploadUrl: string;
  token: string;
  path: string;
  expiresAt: string;
}
