import type { EstadoProducto, ModoVenta } from '@mercado/shared';

// Entidades del módulo catalog (data-model.md). Sin dependencias de NestJS, Drizzle, Redis ni Storage.

export interface Categoria {
  id: string;
  nombre: string;
  /** Spec 011: identificador legible único, imagen opcional y orden de aparición. */
  slug: string;
  imagenUrl: string | null;
  orden: number;
  activa: boolean;
  creadoEn: Date;
  actualizadoEn: Date;
}

export interface Producto {
  id: string;
  puestoId: string;
  categoriaId: string;
  nombre: string;
  descripcion: string | null;
  modoVenta: ModoVenta;
  presentacion: string;
  precioCentimos: number;
  estado: EstadoProducto;
  /** Milésimas (kg o unidades × 1000): entero exacto, sin flotantes. */
  stockMilesimas: number;
  creadoEn: Date;
  actualizadoEn: Date;
}

export interface ImagenProducto {
  id: string;
  productoId: string;
  ruta: string;
  posicion: number;
  principal: boolean;
  creadoEn: Date;
}
