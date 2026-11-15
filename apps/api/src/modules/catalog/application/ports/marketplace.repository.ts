import type { ModoVenta } from '@mercado/shared';
import type { CursorProductos } from '../../domain/cursor.js';

/** Producto visible en el marketplace con la imagen principal y su tienda (vista `v_puestos_publicos`). */
export interface FilaProductoPublico {
  id: string;
  nombre: string;
  presentacion: string;
  modoVenta: ModoVenta;
  precioCentimos: number;
  stockMilesimas: number;
  /** Nombre normalizado: clave de orden y de cursor. */
  nombreBusqueda: string;
  imagenPrincipal: string | null;
  puestoId: string;
  puestoCodigo: string;
  tiendaNombre: string;
}

export interface FiltroPublico {
  puestoId?: string;
  categoriaId?: string;
  /** Texto ya preparado con `prepararBusqueda` (escapado) o `null`. */
  texto: string | null;
  despues: CursorProductos | null;
  /** Se piden `limite + 1` filas para saber si hay otra página. */
  limite: number;
}

export interface DetalleProductoPublico extends FilaProductoPublico {
  descripcion: string | null;
  categoriaId: string;
  categoriaNombre: string;
  /** Hasta 3, la principal primero. */
  imagenes: { ruta: string; principal: boolean }[];
}

/**
 * Lecturas públicas del marketplace (specs 005+006). Solo devuelve productos ACTIVOS de puestos visibles
 * (puesto ACTIVO con comerciante ACTIVA, vista de `market`); nunca expone el estado ni nada más.
 */
export interface MarketplaceRepository {
  listarProductos(filtro: FiltroPublico): Promise<FilaProductoPublico[]>;
  buscarProducto(id: string): Promise<DetalleProductoPublico | null>;
  consultarPorIds(ids: string[]): Promise<FilaProductoPublico[]>;
  /** Categorías con al menos un producto visible, estén activas o no (research R8). */
  categoriasConProductos(): Promise<{ id: string; nombre: string }[]>;
  /** ¿Es pública la tienda del puesto? */
  tiendaVisible(puestoId: string): Promise<boolean>;
}

export const MARKETPLACE_REPOSITORY = Symbol('MARKETPLACE_REPOSITORY');
